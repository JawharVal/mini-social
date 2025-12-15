// server.js
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const db = require('./db');
// --- Profanity filter ---
const PROFANITY_LIST = [
    'fuck',
    'shit',
    'bitch',
    'bastard',
    'asshole',
    'damn',
    'crap',
    'dick',
    'piss',
    "nigga",
    "nigger"
];

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function censorText(text) {
    if (typeof text !== 'string') return text;
    let result = text;

    PROFANITY_LIST.forEach((word) => {
        const pattern = new RegExp(`\\b${escapeRegex(word)}\\b`, 'gi');
        const replacement = '*'.repeat(word.length);
        result = result.replace(pattern, replacement);
    });

    return result;
}
const app = express();
const PORT = 3000;

// Middleware
app.use(express.json());
app.use(
    session({
        secret: 'change-this-secret',
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            sameSite: 'lax'
        }
    })
);

// Static frontend
app.use(express.static(path.join(__dirname, 'public')));

// Auth guard
function requireAuth(req, res, next) {
    if (!req.session.userId) {
        return res.status(401).json({ message: 'Not authenticated' });
    }
    next();
}

function requireAdmin(req, res, next) {
    if (!req.session.userId) {
        return res.status(401).json({ message: 'Not authenticated' });
    }
    db.get(
        'SELECT is_admin FROM users WHERE id = ?',
        [req.session.userId],
        (err, row) => {
            if (err) return res.status(500).json({ message: 'DB error' });
            if (!row || !row.is_admin) {
                return res.status(403).json({ message: 'Admin only' });
            }
            next();
        }
    );
}
// AUTH

app.post('/api/auth/register', (req, res) => {
    const { username, password, name } = req.body;
    if (!username || !password) {
        return res.status(400).json({ message: 'username and password required' });
    }
    if (username.length < 3) {
        return res.status(400).json({ message: 'Username must be at least 3 chars' });
    }
    if (password.length < 4) {
        return res.status(400).json({ message: 'Password must be at least 4 chars' });
    }

    const hash = bcrypt.hashSync(password, 10);

    const sql =
        'INSERT INTO users (username, name, password_hash) VALUES (?,?,?)';
    db.run(sql, [username.trim(), name || username.trim(), hash], function (err) {
        if (err) {
            if (err.message.includes('UNIQUE')) {
                return res.status(400).json({ message: 'Username already taken' });
            }
            console.error(err);
            return res.status(500).json({ message: 'DB error' });
        }
        req.session.userId = this.lastID;
        res.json({ id: this.lastID, username, name: name || username });
    });
});

app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    db.get(
        'SELECT * FROM users WHERE username = ?',
        [username],
        (err, user) => {
            if (err) return res.status(500).json({ message: 'DB error' });
            if (!user) return res.status(400).json({ message: 'Invalid credentials' });

            if (user.is_banned) {
                return res.status(403).json({ message: 'Account is banned' });
            }
            const ok = bcrypt.compareSync(password, user.password_hash);
            if (!ok) return res.status(400).json({ message: 'Invalid credentials' });

            req.session.userId = user.id;
            res.json({ id: user.id, username: user.username, name: user.name });
        }
    );
});

app.get('/api/auth/me', (req, res) => {
    if (!req.session.userId) return res.json(null);
    db.get(
        'SELECT id, username, name, avatar_url, bio, is_admin, is_banned FROM users WHERE id = ?',
        [req.session.userId],
        (err, user) => {
            if (err) return res.status(500).json({ message: 'DB error' });
            res.json(user || null);
        }
    );
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
    req.session.destroy(() => {
        res.json({ message: 'Logged out' });
    });
});

// POSTS

// Create post
app.post('/api/posts', requireAuth, (req, res) => {
    const { content } = req.body;
    if (!content || !content.trim()) {
        return res.status(400).json({ message: 'Content required' });
    }
    if (content.length > 500) {
        return res.status(400).json({ message: 'Post too long (max 500 chars)' });
    }

    const cleanContent = censorText(content.trim());

    db.run(
        'INSERT INTO posts (user_id, content) VALUES (?, ?)',
        [req.session.userId, cleanContent],
        function (err) {
            if (err) return res.status(500).json({ message: 'DB error' });
            res.json({ id: this.lastID, content: cleanContent, user_id: req.session.userId });
        }
    );
});

// Get posts (all or following)
app.get('/api/posts', requireAuth, (req, res) => {
    const currentUserId = req.session.userId;
    const scope = req.query.scope === 'following' ? 'following' : 'all';

    let sql;
    let params;

    if (scope === 'following') {
        sql = `
      SELECT
        p.id,
        p.content,
        p.created_at,
        u.id AS author_id,
        u.username,
        u.name,
        u.avatar_url,
        (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likeCount,
        (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS commentCount,
        EXISTS (
          SELECT 1 FROM post_likes pl
          WHERE pl.post_id = p.id AND pl.user_id = ?
        ) AS likedByMe
      FROM posts p
      JOIN users u ON u.id = p.user_id
      WHERE p.user_id = ?
         OR p.user_id IN (
           SELECT following_id FROM follows WHERE follower_id = ?
         )
      ORDER BY p.created_at DESC
    `;
        params = [currentUserId, currentUserId, currentUserId];
    } else {
        sql = `
      SELECT
        p.id,
        p.content,
        p.created_at,
        u.id AS author_id,
        u.username,
        u.name,
        u.avatar_url,
        (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likeCount,
        (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS commentCount,
        EXISTS (
          SELECT 1 FROM post_likes pl
          WHERE pl.post_id = p.id AND pl.user_id = ?
        ) AS likedByMe
      FROM posts p
      JOIN users u ON u.id = p.user_id
      ORDER BY p.created_at DESC
    `;
        params = [currentUserId];
    }

    db.all(sql, params, (err, rows) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        res.json(rows);
    });
});

// Delete post (only author)
app.delete('/api/posts/:id', requireAuth, (req, res) => {
    const postId = req.params.id;
    db.run(
        'DELETE FROM posts WHERE id = ? AND user_id = ?',
        [postId, req.session.userId],
        function (err) {
            if (err) return res.status(500).json({ message: 'DB error' });
            if (this.changes === 0) {
                return res
                    .status(403)
                    .json({ message: 'Not allowed to delete this post' });
            }
            res.json({ success: true });
        }
    );
});

// COMMENTS

// Get comments for a post (with likes + parent_id)
app.get('/api/posts/:id/comments', requireAuth, (req, res) => {
    const postId = req.params.id;
    const currentUserId = req.session.userId;
    const sql = `
    SELECT
      c.id,
      c.content,
      c.created_at,
      c.parent_id,
      u.id AS author_id,
      u.username,
      u.name,
      u.avatar_url,
      (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) AS likeCount,
      EXISTS (
        SELECT 1 FROM comment_likes cl
        WHERE cl.comment_id = c.id AND cl.user_id = ?
      ) AS likedByMe
    FROM comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.post_id = ?
    ORDER BY c.created_at ASC
  `;
    db.all(sql, [currentUserId, postId], (err, rows) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        res.json(rows);
    });
});

// Add comment (top-level or reply)
app.post('/api/posts/:id/comments', requireAuth, (req, res) => {
    const postId = req.params.id;
    const { content, parentId } = req.body;
    if (!content || !content.trim()) {
        return res.status(400).json({ message: 'Content required' });
    }
    if (content.length > 300) {
        return res.status(400).json({ message: 'Comment too long (max 300 chars)' });
    }

    const cleanContent = censorText(content.trim());
    const pid = parentId || null;

    const sql =
        'INSERT INTO comments (post_id, user_id, parent_id, content) VALUES (?, ?, ?, ?)';
    db.run(
        sql,
        [postId, req.session.userId, pid, cleanContent],
        function (err) {
            if (err) return res.status(500).json({ message: 'DB error' });
            res.json({
                id: this.lastID,
                post_id: postId,
                user_id: req.session.userId,
                parent_id: pid,
                content: cleanContent
            });
        }
    );
});


// Delete comment (only author)
// Delete comment (author or admin)
app.delete('/api/comments/:id', requireAuth, (req, res) => {
    const commentId = req.params.id;
    const currentUserId = req.session.userId;

    db.get(
        'SELECT user_id FROM comments WHERE id = ?',
        [commentId],
        (err, comment) => {
            if (err) return res.status(500).json({ message: 'DB error' });
            if (!comment) {
                return res.status(404).json({ message: 'Comment not found' });
            }

            db.get(
                'SELECT is_admin FROM users WHERE id = ?',
                [currentUserId],
                (err2, userRow) => {
                    if (err2) return res.status(500).json({ message: 'DB error' });

                    const isOwner = comment.user_id === currentUserId;
                    const isAdmin = userRow && userRow.is_admin;

                    if (!isOwner && !isAdmin) {
                        return res
                            .status(403)
                            .json({ message: 'Not allowed to delete this comment' });
                    }

                    db.run(
                        'DELETE FROM comments WHERE id = ?',
                        [commentId],
                        function (err3) {
                            if (err3) return res.status(500).json({ message: 'DB error' });
                            res.json({ success: true });
                        }
                    );
                }
            );
        }
    );
});

// ===== Reports & Admin =====

// Report a comment
app.post('/api/comments/:id/report', requireAuth, (req, res) => {
    const commentId = req.params.id;
    const reporterId = req.session.userId;
    const { reason } = req.body;
    const safeReason =
        typeof reason === 'string' ? reason.trim().slice(0, 300) : null;

    db.get(
        'SELECT user_id AS reported_user_id FROM comments WHERE id = ?',
        [commentId],
        (err, row) => {
            if (err) return res.status(500).json({ message: 'DB error' });
            if (!row) return res.status(404).json({ message: 'Comment not found' });
            if (row.reported_user_id === reporterId) {
                return res
                    .status(400)
                    .json({ message: 'You cannot report your own comment' });
            }

            db.run(
                'INSERT INTO reports (reporter_id, reported_user_id, comment_id, reason) VALUES (?, ?, ?, ?)',
                [reporterId, row.reported_user_id, commentId, safeReason],
                function (err2) {
                    if (err2) return res.status(500).json({ message: 'DB error' });
                    res.json({ id: this.lastID });
                }
            );
        }
    );
});

// Report a user profile
app.post('/api/users/:id/report', requireAuth, (req, res) => {
    const reportedId = parseInt(req.params.id, 10);
    const reporterId = req.session.userId;
    const { reason } = req.body;
    const safeReason =
        typeof reason === 'string' ? reason.trim().slice(0, 300) : null;

    if (reportedId === reporterId) {
        return res.status(400).json({ message: 'You cannot report yourself' });
    }

    db.get('SELECT id FROM users WHERE id = ?', [reportedId], (err, user) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        if (!user) return res.status(404).json({ message: 'User not found' });

        db.run(
            'INSERT INTO reports (reporter_id, reported_user_id, comment_id, reason) VALUES (?, ?, NULL, ?)',
            [reporterId, reportedId, safeReason],
            function (err2) {
                if (err2) return res.status(500).json({ message: 'DB error' });
                res.json({ id: this.lastID });
            }
        );
    });
});
// Report a post
app.post('/api/posts/:id/report', requireAuth, (req, res) => {
    const postId = req.params.id;
    const reporterId = req.session.userId;
    const { reason } = req.body;
    const safeReason =
        typeof reason === 'string' ? reason.trim().slice(0, 300) : null;

    db.get(
        'SELECT user_id AS reported_user_id FROM posts WHERE id = ?',
        [postId],
        (err, row) => {
            if (err) return res.status(500).json({ message: 'DB error' });
            if (!row) return res.status(404).json({ message: 'Post not found' });
            if (row.reported_user_id === reporterId) {
                return res
                    .status(400)
                    .json({ message: 'You cannot report your own post' });
            }

            // We use the same reports table; comment_id = NULL => profile/post report
            db.run(
                'INSERT INTO reports (reporter_id, reported_user_id, comment_id, reason) VALUES (?, ?, NULL, ?)',
                [reporterId, row.reported_user_id, safeReason],
                function (err2) {
                    if (err2) return res.status(500).json({ message: 'DB error' });
                    res.json({ id: this.lastID });
                }
            );
        }
    );
});

// Get reports (admin)
app.get('/api/admin/reports', requireAuth, requireAdmin, (req, res) => {
    const status = req.query.status || null;

    const sql = `
    SELECT
      r.id,
      r.reason,
      r.status,
      r.created_at,
      r.reported_user_id AS reported_id,
      rep.id AS reporter_id,
      rep.username AS reporter_username,
      u.username AS reported_username,
      r.comment_id,
      c.content AS comment_content
    FROM reports r
    JOIN users rep ON rep.id = r.reporter_id
    JOIN users u ON u.id = r.reported_user_id
    LEFT JOIN comments c ON c.id = r.comment_id
    WHERE (? IS NULL OR r.status = ?)
    ORDER BY r.created_at DESC
  `;
    db.all(sql, [status, status], (err, rows) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        res.json(rows);
    });
});

// Update report status (admin)
app.patch(
    '/api/admin/reports/:id/status',
    requireAuth,
    requireAdmin,
    (req, res) => {
        const reportId = req.params.id;
        const { status } = req.body;
        const allowed = ['open', 'resolved', 'rejected'];
        if (!allowed.includes(status)) {
            return res.status(400).json({ message: 'Invalid status' });
        }

        db.run(
            'UPDATE reports SET status = ? WHERE id = ?',
            [status, reportId],
            function (err) {
                if (err) return res.status(500).json({ message: 'DB error' });
                if (this.changes === 0) {
                    return res.status(404).json({ message: 'Report not found' });
                }
                res.json({ success: true });
            }
        );
    }
);

// Ban / unban users (admin)
// Ban / unban users (admin)
app.post(
    '/api/admin/users/:id/ban',
    requireAuth,
    requireAdmin,
    (req, res) => {
        const targetId = parseInt(req.params.id, 10);
        if (targetId === req.session.userId) {
            return res.status(400).json({ message: 'You cannot ban yourself' });
        }

        db.serialize(() => {
            db.run(
                'UPDATE users SET is_banned = 1 WHERE id = ?',
                [targetId],
                function (err) {
                    if (err) return res.status(500).json({ message: 'DB error' });
                    if (this.changes === 0) {
                        return res.status(404).json({ message: 'User not found' });
                    }

                    // Delete all their content and relations
                    db.run('DELETE FROM comments WHERE user_id = ?', [targetId], (e) => {
                        if (e) console.error('Error deleting comments for user', targetId, e);
                    });
                    db.run('DELETE FROM posts WHERE user_id = ?', [targetId], (e) => {
                        if (e) console.error('Error deleting posts for user', targetId, e);
                    });
                    db.run(
                        'DELETE FROM post_likes WHERE user_id = ?',
                        [targetId],
                        (e) => {
                            if (e)
                                console.error('Error deleting post likes for user', targetId, e);
                        }
                    );
                    db.run(
                        'DELETE FROM comment_likes WHERE user_id = ?',
                        [targetId],
                        (e) => {
                            if (e)
                                console.error(
                                    'Error deleting comment likes for user',
                                    targetId,
                                    e
                                );
                        }
                    );
                    db.run(
                        'DELETE FROM follows WHERE follower_id = ? OR following_id = ?',
                        [targetId, targetId],
                        (e) => {
                            if (e)
                                console.error('Error deleting follows for user', targetId, e);
                        }
                    );
                    db.run(
                        'UPDATE reports SET status = "resolved" WHERE reported_user_id = ?',
                        [targetId],
                        (e) => {
                            if (e)
                                console.error(
                                    'Error updating reports for banned user',
                                    targetId,
                                    e
                                );
                        }
                    );

                    // Respond once; cleanup continues in background
                    res.json({ success: true });
                }
            );
        });
    }
);
// List all banned users (admin)
app.get('/api/admin/users/banned', requireAuth, requireAdmin, (req, res) => {
    const sql = `
    SELECT
      id,
      username,
      name,
      avatar_url,
      is_banned,
      created_at
    FROM users
    WHERE is_banned = 1
    ORDER BY username
  `;
    db.all(sql, [], (err, rows) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        res.json(rows);
    });
});

app.post(
    '/api/admin/users/:id/unban',
    requireAuth,
    requireAdmin,
    (req, res) => {
        const targetId = parseInt(req.params.id, 10);
        db.run(
            'UPDATE users SET is_banned = 0 WHERE id = ?',
            [targetId],
            function (err) {
                if (err) return res.status(500).json({ message: 'DB error' });
                if (this.changes === 0) {
                    return res.status(404).json({ message: 'User not found' });
                }
                res.json({ success: true });
            }
        );
    }
);

// Like/unlike comment
app.post('/api/comments/:id/like', requireAuth, (req, res) => {
    const commentId = req.params.id;
    const userId = req.session.userId;

    db.get(
        'SELECT id FROM comment_likes WHERE comment_id = ? AND user_id = ?',
        [commentId, userId],
        (err, row) => {
            if (err) return res.status(500).json({ message: 'DB error' });

            if (row) {
                db.run(
                    'DELETE FROM comment_likes WHERE id = ?',
                    [row.id],
                    function (err2) {
                        if (err2) return res.status(500).json({ message: 'DB error' });
                        return res.json({ liked: false });
                    }
                );
            } else {
                db.run(
                    'INSERT INTO comment_likes (comment_id, user_id) VALUES (?, ?)',
                    [commentId, userId],
                    function (err2) {
                        if (err2) return res.status(500).json({ message: 'DB error' });
                        return res.json({ liked: true });
                    }
                );
            }
        }
    );
});

//  POST LIKES

app.post('/api/posts/:id/like', requireAuth, (req, res) => {
    const postId = req.params.id;
    const userId = req.session.userId;

    db.get(
        'SELECT id FROM post_likes WHERE post_id = ? AND user_id = ?',
        [postId, userId],
        (err, row) => {
            if (err) return res.status(500).json({ message: 'DB error' });

            if (row) {
                db.run(
                    'DELETE FROM post_likes WHERE id = ?',
                    [row.id],
                    function (err2) {
                        if (err2) return res.status(500).json({ message: 'DB error' });
                        return res.json({ liked: false });
                    }
                );
            } else {
                db.run(
                    'INSERT INTO post_likes (post_id, user_id) VALUES (?, ?)',
                    [postId, userId],
                    function (err2) {
                        if (err2) return res.status(500).json({ message: 'DB error' });
                        return res.json({ liked: true });
                    }
                );
            }
        }
    );
});

//  PROFILES + FOLLOW

// Profile info + stats
app.get('/api/users/:id', requireAuth, (req, res) => {
    const userId = req.params.id;
    const currentUserId = req.session.userId;

    const sql = `
        SELECT
            u.id,
            u.username,
            u.name,
            u.bio,
            u.avatar_url,
            u.is_banned,
            (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS postCount,
            (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followerCount,
            (SELECT COUNT(*) FROM follows f WHERE f.follower_id = u.id) AS followingCount,
            EXISTS(
                SELECT 1 FROM follows f
                WHERE f.follower_id = ? AND f.following_id = u.id
            ) AS isFollowing
        FROM users u
        WHERE u.id = ?
    `;


    db.get(sql, [currentUserId, userId], (err, user) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        if (!user) return res.status(404).json({ message: 'User not found' });
        res.json(user);
    });
});

// Posts of a specific user
app.get('/api/users/:id/posts', requireAuth, (req, res) => {
    const userId = req.params.id;
    const currentUserId = req.session.userId;
    const sql = `
    SELECT
      p.id,
      p.content,
      p.created_at,
      u.id AS author_id,
      u.username,
      u.name,
      u.avatar_url,
      (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likeCount,
      (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS commentCount,
      EXISTS (
        SELECT 1 FROM post_likes pl
        WHERE pl.post_id = p.id AND pl.user_id = ?
      ) AS likedByMe
    FROM posts p
    JOIN users u ON u.id = p.user_id
    WHERE p.user_id = ?
    ORDER BY p.created_at DESC
  `;
    db.all(sql, [currentUserId, userId], (err, rows) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        res.json(rows);
    });
});

// Update own profile (name, bio, avatar URL)
app.patch('/api/users/me', requireAuth, (req, res) => {
    const { name, bio, avatarUrl } = req.body;
    const userId = req.session.userId;

    const cleanName =
        typeof name === 'string' ? censorText(name.trim()) : null;
    const cleanBio =
        typeof bio === 'string' ? censorText(bio.trim()) : null;
    const cleanAvatar =
        typeof avatarUrl === 'string' && avatarUrl.trim().length > 0
            ? avatarUrl.trim()
            : null;

    const sql = `
        UPDATE users
        SET name = COALESCE(?, name),
            bio = COALESCE(?, bio),
            avatar_url = COALESCE(?, avatar_url)
        WHERE id = ?
    `;
    db.run(sql, [cleanName, cleanBio, cleanAvatar, userId], function (err) {
        if (err) return res.status(500).json({ message: 'DB error' });
        db.get(
            'SELECT id, username, name, bio, avatar_url FROM users WHERE id = ?',
            [userId],
            (err2, user) => {
                if (err2) return res.status(500).json({ message: 'DB error' });
                res.json(user);
            }
        );
    });
});

// Follow/unfollow
app.post('/api/users/:id/follow', requireAuth, (req, res) => {
    const targetId = parseInt(req.params.id, 10);
    const currentUserId = req.session.userId;

    if (targetId === currentUserId) {
        return res.status(400).json({ message: 'Cannot follow yourself' });
    }

    db.get(
        'SELECT id FROM follows WHERE follower_id = ? AND following_id = ?',
        [currentUserId, targetId],
        (err, row) => {
            if (err) return res.status(500).json({ message: 'DB error' });

            if (row) {
                db.run(
                    'DELETE FROM follows WHERE id = ?',
                    [row.id],
                    function (err2) {
                        if (err2) return res.status(500).json({ message: 'DB error' });
                        res.json({ following: false });
                    }
                );
            } else {
                db.run(
                    'INSERT INTO follows (follower_id, following_id) VALUES (?, ?)',
                    [currentUserId, targetId],
                    function (err2) {
                        if (err2) return res.status(500).json({ message: 'DB error' });
                        res.json({ following: true });
                    }
                );
            }
        }
    );
});

// Followers list
app.get('/api/users/:id/followers', requireAuth, (req, res) => {
    const targetId = req.params.id;
    const currentUserId = req.session.userId;

    const sql = `
    SELECT
      u.id,
      u.username,
      u.name,
      u.avatar_url,
      EXISTS(
        SELECT 1 FROM follows f2
        WHERE f2.follower_id = ? AND f2.following_id = u.id
      ) AS isFollowing
    FROM follows f
    JOIN users u ON u.id = f.follower_id
    WHERE f.following_id = ?
    ORDER BY u.username
  `;
    db.all(sql, [currentUserId, targetId], (err, rows) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        res.json(rows);
    });
});

// Following list
app.get('/api/users/:id/following', requireAuth, (req, res) => {
    const targetId = req.params.id;
    const currentUserId = req.session.userId;

    const sql = `
    SELECT
      u.id,
      u.username,
      u.name,
      u.avatar_url,
      EXISTS(
        SELECT 1 FROM follows f2
        WHERE f2.follower_id = ? AND f2.following_id = u.id
      ) AS isFollowing
    FROM follows f
    JOIN users u ON u.id = f.following_id
    WHERE f.follower_id = ?
    ORDER BY u.username
  `;
    db.all(sql, [currentUserId, targetId], (err, rows) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        res.json(rows);
    });
});

//  "MY LIKES"

// Posts liked by current user
app.get('/api/users/me/likes/posts', requireAuth, (req, res) => {
    const userId = req.session.userId;
    const sql = `
    SELECT
      p.id,
      p.content,
      p.created_at,
      u.id AS author_id,
      u.username,
      u.name,
      u.avatar_url,
      (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likeCount,
      (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS commentCount
    FROM post_likes pl
    JOIN posts p ON p.id = pl.post_id
    JOIN users u ON u.id = p.user_id
    WHERE pl.user_id = ?
    ORDER BY pl.created_at DESC
  `;
    db.all(sql, [userId], (err, rows) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        res.json(rows);
    });
});

// Comments liked by current user
app.get('/api/users/me/likes/comments', requireAuth, (req, res) => {
    const userId = req.session.userId;
    const sql = `
    SELECT
      c.id,
      c.content,
      c.created_at,
      c.post_id,
      u.id AS author_id,
      u.username,
      u.name,
      u.avatar_url
    FROM comment_likes cl
    JOIN comments c ON c.id = cl.comment_id
    JOIN users u ON u.id = c.user_id
    WHERE cl.user_id = ?
    ORDER BY cl.created_at DESC
  `;
    db.all(sql, [userId], (err, rows) => {
        if (err) return res.status(500).json({ message: 'DB error' });
        res.json(rows);
    });
});

//  START

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
