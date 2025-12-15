# Mini Social Media Platform (Task 2)

A small but feature-rich social media web app built for the **“Social Media Platform”** task.

- Frontend: **HTML, CSS, JavaScript** (no framework)
- Backend: **Node.js + Express.js**
- Database: **SQLite** (via `sqlite3`)

Users can register, create posts, comment (with threaded replies), like content, follow each other, edit profiles with avatars, and admins can moderate reports and ban/unban users.

---

## Features

### Core user features

- **Authentication**
  - Register/login/logout with username + password
  - Passwords stored as bcrypt hashes
  - Session-based auth using `express-session`

- **User profiles**
  - Username + display name
  - Bio and avatar image URL
  - Profile page shows:
    - Post count
    - Followers / following counts
    - Recent posts
    - For yourself: posts you liked, comments you liked

- **Posts**
  - Create text posts (with length validation)
  - Feed supports:
    - **All posts** (global feed)
    - **Following** (posts from you + people you follow)
  - Like / unlike posts
  - Post like counter

- **Comments**
  - Comment on posts
  - **Threaded replies** (reply to comments; indented tree view)
  - Like / unlike comments
  - Comment like counter

- **Follow system**
  - Follow / unfollow users
  - View full lists of:
    - Followers
    - Following
  - Click any username to open their profile

- **Profile editing**
  - Edit name
  - Edit bio
  - Change avatar image URL
  - Changes update everywhere (feed, comments, profile, followers list, etc.)

### Moderation & admin tools

- **Profanity filter**
  - Simple server-side filter replaces offensive words with `*****`
  - Applied to posts, comments, and editable profile fields (name, bio)

- **Reporting**
  - **Report comments** (from the comments under a post)
  - **Report posts** (from the post actions)
  - **Report user profiles** (from the profile page)
  - All reports go into a `reports` table and are visible to admins

- **Admin panel**
  - Visible only for users with `is_admin = 1`
  - Features:
    - **Open reports list**
      - Shows reporter and reported (clickable to open their profiles)
      - Shows comment content if the report is on a comment
      - Actions:
        - Mark report as **resolved**
        - **Delete comment** (when it’s a comment report)
        - **Ban user** (reported user)
    - **Banned users list**
      - Shows all currently banned accounts
      - Each entry:
        - Avatar + username (clickable to open profile)
        - “Unban” button

- **Banning**
  - Banned users:
    - Cannot log in (`/api/auth/login` checks `is_banned`)
    - Have all their content removed:
      - Their posts
      - Their comments
      - Their likes
      - Their follow relationships
    - All reports involving them are automatically marked as resolved
  - Admin can **unban** users from the “Banned users” list

---

## Tech stack

**Backend**

- Node.js
- Express.js
- express-session
- bcryptjs
- sqlite3

**Frontend**

- HTML5
- CSS3 (simple custom styling)
- Vanilla JavaScript (ES6)
  - Fetch API for calling the backend
  - Single-page style UI (no page reloads after login)

---

## Project structure

```text
.
├── server.js        # Express server, routes, session handling, profanity filter
├── db.js            # SQLite connection + schema creation
├── make-admin.js    # Helper script to promote a user to admin
├── social.db        # SQLite database file (auto-created)
├── package.json
└── public/
    ├── index.html   # Main UI
    ├── styles.css   # Styling
    └── app.js       # Frontend logic
