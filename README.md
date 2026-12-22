# Study Share

Needs Node.js (LTS) and a free Supabase account.

## Supabase
1. Create a project.
2. Authentication > sign-in settings: turn off "Allow new users to sign up".
3. Authentication > Users > Add user (your email and password, auto-confirm). Copy the user ID.
4. Open supabase/setup.sql, paste your ID over YOUR-ADMIN-USER-ID, then run it in the SQL Editor.
5. Copy the project URL and anon/publishable key from the project's API settings.

## Run on your computer
1. Copy .env.example to .env.local and fill in both values.
2. `npm install`
3. `npm run dev`
4. Open http://localhost:3000 (upload at http://localhost:3000/admin).

## Put it online (Vercel)
1. Push this folder to a GitHub repository.
2. In Vercel: Add New > Project, import the repository.
3. Add the two variables from .env.local, then Deploy.

Share the main link with students. You upload at /admin.
