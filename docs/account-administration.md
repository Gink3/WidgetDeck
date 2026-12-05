# Settings and account administration

Settings separates **Account**, **Utilities**, **Widgets** and **API keys** into
keyboard-accessible tabs. Administrators also see **Users**. The selected tab can
be linked with `/settings#users`, `/settings#utilities` or `/settings#api-keys`.
Existing anchors, including `/settings#utility-categories-panel`, still open the
right section. Installed widget preferences retain their existing forms and API.

In **Settings → Users → Create user**, enter a username, initial password and
role. Normal user is the default. Usernames follow the existing signup rules:
3–40 letters, numbers, hyphens or underscores. Passwords require 10–1024
characters, are hashed using the existing account system, and are never included
in the user list. Share the initial password privately with the account owner.
Creating a user does not switch the administrator's session to the new account.
Admins may create accounts even when public registration is disabled.

Use a user's **Role** selection and **Save role** to promote or demote them.
Normal users manage their own data. Admins additionally manage accounts and
email administration; no new access to another user's private widget records is
granted. Roles are checked against the database for every request, so a role
change applies to existing browser sessions without deleting or signing out the
account. Role edits preserve user IDs, passwords, settings and widget data.

The Users UI and `/api/admin/users` endpoints require an administrator's browser
session; API keys cannot use them. Writes require the account form CSRF token.
Stale role updates are rejected, and concurrent edits cannot remove the last
administrator. Your own admin role must be changed by another administrator.
The bootstrap administrator named by `DASHBOARD_ADMIN_USERNAME` is managed by
deployment configuration and cannot be demoted here while configured.

Existing installations keep their current role flags. If no administrator has
been configured, use the existing `DASHBOARD_ADMIN_USERNAME` and
`DASHBOARD_ADMIN_PASSWORD` deployment settings and restart. An existing account
with that name is promoted while retaining its original password. Do not put
credentials into source control. Public signup remains controlled by the existing
`DASHBOARD_REGISTRATION_ENABLED` option and always creates normal users.

The account administration API provides `GET`/`POST /api/admin/users` and
`PUT /api/admin/users/<id>/role`. Creation accepts `username`, `password`, and
`role` (`user` or `admin`). Role updates require `role` and `expected_role` to
avoid silently overwriting an edit by another administrator. The API has no
account deletion or password replacement operation.
