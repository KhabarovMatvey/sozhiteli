<#import "template.ftl" as layout>
<@layout.registrationLayout; section>
    <#if section = "header">
        ${msg("emailCodeTitle")}
    <#elseif section = "form">
        <form id="sozhiteli-email-code" class="email-code" action="${url.loginAction}" method="post">
            <#if emailCodeSent>
                <p id="email-code-address" class="email-code__intro">
                    ${msg("emailCodeSentTo")}
                    <strong>${verificationAddress}</strong>
                </p>
                <div class="email-code__field">
                    <label class="email-code__label" for="code">${msg("emailCodeLabel")}</label>
                    <div class="email-code__entry" dir="ltr">
                        <input class="email-code__input" id="code" name="code" type="text"
                               inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}"
                               aria-describedby="email-code-address email-code-validity"
                               maxlength="6" required autofocus>
                        <div class="email-code__cells" aria-hidden="true" hidden>
                            <#list 1..6 as digit>
                                <span class="email-code__cell"></span>
                            </#list>
                        </div>
                    </div>
                    <p id="email-code-validity" class="email-code__hint">${msg("emailCodeValidity")}</p>
                </div>
            </#if>
            <div class="email-code__actions">
                <#if emailCodeSent>
                    <button class="email-code__button email-code__button--primary" type="submit">
                        ${msg("emailCodeConfirm")}
                    </button>
                </#if>
                <button class="email-code__button <#if emailCodeSent>email-code__button--secondary<#else>email-code__button--primary</#if>"
                        type="submit" name="resend" value="1" formnovalidate>
                    ${msg("emailCodeResend")}
                </button>
                <#if isAppInitiatedAction??>
                    <button class="email-code__button email-code__button--quiet"
                            type="submit" name="cancel-aia" value="true" formnovalidate>
                        ${msg("doCancel")}
                    </button>
                </#if>
            </div>
        </form>
        <#if emailCodeSent>
            <script src="${url.resourcesPath}/js/email-code.js" defer></script>
        </#if>
    </#if>
</@layout.registrationLayout>
