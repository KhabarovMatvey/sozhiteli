FROM quay.io/keycloak/keycloak:26.8.1 AS keycloak

FROM eclipse-temurin:21-jdk AS compile
WORKDIR /build
COPY --from=keycloak /opt/keycloak/lib/lib/main /keycloak-libs
COPY VerifyEmailCode.java .
RUN mkdir -p classes/META-INF/services \
    && javac --release 21 -cp '/keycloak-libs/*' -d classes VerifyEmailCode.java \
    && printf '%s\n' 'ru.uzhivemsya.keycloak.VerifyEmailCode' \
        > classes/META-INF/services/org.keycloak.authentication.RequiredActionFactory \
    && jar --create --file email-code.jar -C classes .

FROM keycloak
COPY --from=compile /build/email-code.jar /opt/keycloak/providers/sozhiteli-email-code.jar
