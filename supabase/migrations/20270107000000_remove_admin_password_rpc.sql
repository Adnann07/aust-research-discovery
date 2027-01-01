-- The admin password is rotated only in the SQL editor (see README); moderators can no longer change it from the app.
revoke execute on function public.change_admin_password(text, text) from authenticated;
