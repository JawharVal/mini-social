// make-admin.js
const db = require('./db');

const username = process.argv[2];

if (!username) {
    console.error('Usage: node make-admin.js <username>');
    process.exit(1);
}

db.run(
    'UPDATE users SET is_admin = 1 WHERE username = ?',
    [username],
    function (err) {
        if (err) {
            console.error('DB error:', err.message);
        } else if (this.changes === 0) {
            console.log('No user found with username:', username);
        } else {
            console.log('User set as admin:', username);
        }
        db.close();
    }
);

//node make-admin.js aaa