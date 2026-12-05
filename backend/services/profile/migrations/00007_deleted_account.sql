-- +goose Up
CREATE TABLE deleted_account (
    user_id uuid PRIMARY KEY
);

-- +goose StatementBegin
CREATE FUNCTION profile_delete_account(account_id uuid) RETURNS bigint
    LANGUAGE plpgsql AS
$$
DECLARE
    deleted bigint;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(account_id::text, 50729));
    INSERT INTO deleted_account (user_id) VALUES (account_id) ON CONFLICT DO NOTHING;
    DELETE FROM profile WHERE user_id = account_id;
    GET DIAGNOSTICS deleted = ROW_COUNT;
    RETURN deleted;
END;
$$;
-- +goose StatementEnd

-- A token issued before account deletion can still reach PUT /v1/me/profile.
-- Serialize profile upserts with account cleanup for the same user.
-- +goose StatementBegin
CREATE FUNCTION profile_require_active_account() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text, 50729));
    IF EXISTS (SELECT 1 FROM deleted_account WHERE user_id = NEW.user_id) THEN
        RAISE check_violation USING CONSTRAINT = 'profile_account_active',
            MESSAGE = 'profile belongs to a deleted account';
    END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER profile_require_active_account
    BEFORE INSERT ON profile
    FOR EACH ROW EXECUTE FUNCTION profile_require_active_account();

-- +goose Down
DROP TRIGGER profile_require_active_account ON profile;
DROP FUNCTION profile_require_active_account();
DROP FUNCTION profile_delete_account(uuid);
DROP TABLE deleted_account;
