package ru.uzhivemsya.keycloak;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import org.keycloak.authentication.RequiredActionContext;
import org.keycloak.authentication.requiredactions.VerifyEmail;
import org.keycloak.common.util.Time;
import org.keycloak.email.EmailException;
import org.keycloak.email.EmailSenderProvider;
import org.keycloak.events.Details;
import org.keycloak.events.Errors;
import org.keycloak.events.EventType;
import org.keycloak.models.SingleUseObjectProvider;
import org.keycloak.models.UserModel;
import org.keycloak.sessions.AuthenticationSessionModel;

public final class VerifyEmailCode extends VerifyEmail {
    private static final String THEME = "sozhiteli";
    private static final String VERIFICATION_POLICY = "sozhiteliEmailVerification";
    private static final String VERIFY_EMAIL = UserModel.RequiredAction.VERIFY_EMAIL.name();
    private static final String CHALLENGE = "sozhiteli-email-code-challenge";
    private static final int VALID_SECONDS = 600;
    private static final int RESEND_SECONDS = 45;
    private static final int ATTEMPTS = 5;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Pattern CODE = Pattern.compile("[0-9]{6}");

    @Override
    public int order() {
        return 1;
    }

    @Override
    public void evaluateTriggers(RequiredActionContext context) {
        if (!THEME.equals(context.getRealm().getLoginTheme())) {
            super.evaluateTriggers(context);
            return;
        }
        var user = context.getUser();
        var session = context.getAuthenticationSession();
        var policy = user.getAttributeStream(VERIFICATION_POLICY).limit(2).toList();
        if (policy.equals(List.of("optional"))) {
            // Clear previous login requirements. The user's explicit kc_action remains available.
            user.removeRequiredAction(VERIFY_EMAIL);
            session.removeRequiredAction(VERIFY_EMAIL);
        } else if (policy.equals(List.of("required"))) {
            if (usesCode(context) && user.getRequiredActionsStream().noneMatch(UserModel.RequiredAction.UPDATE_EMAIL.name()::equals)) {
                session.addRequiredAction(VERIFY_EMAIL);
            }
        } else {
            super.evaluateTriggers(context);
        }
    }

    @Override
    public void requiredActionChallenge(RequiredActionContext context) {
        if (!usesCode(context)) {
            super.requiredActionChallenge(context);
            return;
        }
        String challenge = context.getAuthenticationSession().getAuthNote(CHALLENGE);
        if (challenge == null) {
            sendCode(context);
        } else {
            showForm(context, null, context.getSession().singleUseObjects().contains(challenge));
        }
    }

    @Override
    public void processAction(RequiredActionContext context) {
        if (!usesCode(context)) {
            super.processAction(context);
            return;
        }
        var fields = context.getHttpRequest().getDecodedFormParameters();
        if (fields.containsKey("resend")) {
            sendCode(context);
            return;
        }
        checkCode(context, fields.getFirst("code"));
    }

    private static boolean usesCode(RequiredActionContext context) {
        String email = context.getUser().getEmail();
        return THEME.equals(context.getRealm().getLoginTheme())
                && !context.getUser().isEmailVerified()
                && email != null && !email.isBlank();
    }

    private static void sendCode(RequiredActionContext context) {
        AuthenticationSessionModel session = context.getAuthenticationSession();
        SingleUseObjectProvider cache = context.getSession().singleUseObjects();
        String previous = session.getAuthNote(CHALLENGE);
        boolean hasPreviousCode = previous != null && cache.contains(previous);
        String address = context.getUser().getEmail();
        String cooldown = CHALLENGE + ":resend:" + context.getRealm().getId() + ":"
                + digest(address.toLowerCase(Locale.ROOT));
        if (!cache.putIfAbsent(cooldown, RESEND_SECONDS)) {
            showForm(context, "emailCodeCooldown", hasPreviousCode);
            return;
        }

        String code = String.format(Locale.ROOT, "%06d", RANDOM.nextInt(1_000_000));
        var event = context.getEvent().clone().event(EventType.SEND_VERIFY_EMAIL).detail(Details.EMAIL, address);
        try {
            context.getSession().getProvider(EmailSenderProvider.class).send(
                    context.getRealm().getSmtpConfig(), address,
                    "Код подтверждения почты — Уживемся",
                    "Ваш код подтверждения: " + code + "\n\nКод действует 10 минут.",
                    "<p>Ваш код подтверждения: <strong>" + code + "</strong></p><p>Код действует 10 минут.</p>");
        } catch (EmailException error) {
            event.error(Errors.EMAIL_SEND_FAILED);
            showForm(context, "emailCodeSendFailed", hasPreviousCode);
            return;
        }

        String challenge = CHALLENGE + ":" + UUID.randomUUID();
        cache.put(challenge, VALID_SECONDS, Map.of(
                "digest", digest(challenge + code),
                "address", address,
                "expires", Integer.toString(Time.currentTime() + VALID_SECONDS),
                "attempts", Integer.toString(ATTEMPTS)));
        session.setAuthNote(CHALLENGE, challenge);
        if (previous != null) {
            cache.remove(previous);
        }
        event.success();
        showForm(context, null, true);
    }

    private static void checkCode(RequiredActionContext context, String input) {
        AuthenticationSessionModel session = context.getAuthenticationSession();
        SingleUseObjectProvider cache = context.getSession().singleUseObjects();
        String challenge = session.getAuthNote(CHALLENGE);
        if (challenge == null || input == null || !CODE.matcher(input).matches()) {
            showForm(context, "emailCodeInvalid", challenge != null && cache.contains(challenge));
            return;
        }

        // Removing the entry atomically serializes guesses and makes a successful code single-use.
        Map<String, String> state = cache.remove(challenge);
        if (state == null || !context.getUser().getEmail().equals(state.get("address"))) {
            showForm(context, "emailCodeExpired", false);
            return;
        }
        int remaining = Integer.parseInt(state.get("expires")) - Time.currentTime();
        if (remaining <= 0) {
            showForm(context, "emailCodeExpired", false);
            return;
        }

        if (MessageDigest.isEqual(bytes(state.get("digest")), bytes(digest(challenge + input)))) {
            session.removeAuthNote(CHALLENGE);
            context.getUser().setEmailVerified(true);
            context.getEvent().clone().event(EventType.VERIFY_EMAIL)
                    .detail(Details.EMAIL, state.get("address")).success();
            context.success();
            return;
        }

        int attempts = Integer.parseInt(state.get("attempts")) - 1;
        if (attempts > 0) {
            cache.put(challenge, remaining, Map.of(
                    "digest", state.get("digest"), "address", state.get("address"),
                    "expires", state.get("expires"), "attempts", Integer.toString(attempts)));
        }
        showForm(context, attempts > 0 ? "emailCodeInvalid" : "emailCodeAttemptsExceeded", attempts > 0);
    }

    private static void showForm(RequiredActionContext context, String error, boolean hasCode) {
        var form = context.form().setAttribute("emailCodeSent", hasCode)
                .setAttribute("verificationAddress", context.getUser().getEmail());
        if (error != null) {
            form.setError(error);
        }
        context.challenge(form.createForm("sozhiteli-email-code.ftl"));
    }

    private static byte[] bytes(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }

    private static String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes(value)));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-256 is required", error);
        }
    }
}
