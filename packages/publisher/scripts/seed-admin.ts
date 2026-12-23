/**
 * Makes someone an admin. Needed once per environment, because only admins can make other admins.
 * They need to have signed up first.
 *
 * Usage: DATABASE_URL=<the connection string of the project's postgres user> pnpm db:seed-admin <email>
 */
import postgres from 'postgres';

const email = process.argv[2]?.toLowerCase();
const url = process.env.DATABASE_URL;
if (!email || !url) {
    console.error('Usage: DATABASE_URL=<url> pnpm db:seed-admin <email>');
    process.exit(1);
}

const sql = postgres(url, { max: 1 });
try {
    await sql.begin(async (tx) => {
        const users = await tx<{ id: string }[]>`
            select id from auth.users
            where lower(email) = ${email} and email_confirmed_at is not null`;
        const [user] = users;
        if (!user || users.length > 1) {
            throw new Error(
                `Expected one user with the verified email ${email}, but found ${users.length}. Have they signed up?`
            );
        }
        await tx`
            insert into profiles (user_id, is_admin) values (${user.id}, true)
            on conflict (user_id) do update set is_admin = true`;
        await tx`
            insert into audit_log (via, action, target, details)
            values ('system', 'admin.grant', ${`user/${user.id}`}, '{"script": "seed-admin"}')`;
        console.log(`${email} is now an admin.`);
    });
} finally {
    await sql.end();
}
