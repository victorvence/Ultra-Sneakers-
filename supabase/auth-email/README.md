# Ultra Sneakers — Auth email branding (deployment checklist)

These templates are prepared for the hosted Supabase Auth email editor. Committing them does **not** configure the live project or send messages.

## Sender and SMTP
- In the project's Authentication SMTP settings, use a verified sending account and the sender display name `Ultra Sneakers`.
- The store's separately provided Gmail account is the intended sender. Do not put email addresses, normal Google passwords, app passwords, SMTP credentials, API keys, or administrator contact addresses into source control. Configure them securely in the hosting dashboard.
- A Gmail account using SMTP may require two-step verification and a Google app password, if eligible. For higher-volume production mail, use an authenticated transactional-email provider; verify deliverability and sender alignment first.
- Keep customer-auth emails separate from admin order/message/account alerts.
- Do not enable SMS verification without configuring and testing a supported SMS provider. SMS sender display and availability depend on the provider and country.

## Hosted Auth templates
In Authentication > Email Templates, set subjects and paste the matching HTML. Confirm that the current application supports whichever flow you enable; keep existing confirmation links during migration.
| Flow | Subject | File |
|---|---|---|
| Signup | Ultra Sneakers — Confirm your account | confirmation.html |
| Recovery | Ultra Sneakers — Reset your password | recovery.html |
| Magic link / OTP | Ultra Sneakers — Sign in securely | magic_link.html |
| Email change | Ultra Sneakers — Confirm your new email | email_change.html |
| Password changed | Ultra Sneakers — Your password was changed | password_changed_notification.html |

## Release gate
- Template source only: live SMTP, auth settings, native verification/recovery UI, web callback URLs, admin delivery preferences, payment notifications, push notifications, and SMS still require implementation/configuration and end-to-end verification.
- Test delivery to a permitted test inbox, check display name and actual sender, click the confirmation link from a new test account, verify login is blocked before confirmation, and test password reset and invalid/expired/reused codes. Check both native and web flows before enabling them in production.
- Make sure existing sign-in and checkout work; never weaken the account verification settings to make a test pass.
- Test admin notifications separately on payment confirmation, inbound customer support message and new account creation. Never send customer passwords or verification codes to administrators.

Official documentation: https://supabase.com/docs/guides/auth/auth-email-templates and https://supabase.com/docs/guides/auth/auth-smtp.
