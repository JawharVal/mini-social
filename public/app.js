let currentUser = null;
let currentFeedScope = 'all'; // all | following

const authSection = document.getElementById('auth-section');
const appSection = document.getElementById('app-section');
const currentUserSpan = document.getElementById('current-user');
const logoutBtn = document.getElementById('logout-btn');
const feedDiv = document.getElementById('feed');
const profilePanel = document.getElementById('profile-panel');
const feedAllBtn = document.getElementById('feed-all');
const feedFollowingBtn = document.getElementById('feed-following');
const adminCard = document.getElementById('admin-card');
const adminReportsDiv = document.getElementById('admin-reports');
const adminBannedDiv = document.getElementById('admin-banned');
// Helpers

function getAvatarUrl(raw, username) {
    if (raw && raw.trim()) return raw;
    // Fallback avatar service
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(
        username || '?'
    )}&background=0f172a&color=fff&size=64`;
}

function showApp() {
    if (currentUser) {
        authSection.classList.add('hidden');
        appSection.classList.remove('hidden');

        currentUserSpan.textContent = `@${currentUser.username}`;
        logoutBtn.classList.remove('hidden');
        if (currentUser && currentUser.is_admin) {
            if (adminCard) {
                adminCard.classList.remove('hidden');
                loadAdminReports();
                loadAdminBanned();
            }
        } else if (adminCard) {
            adminCard.classList.add('hidden');
            if (adminReportsDiv) adminReportsDiv.innerHTML = '';
            if (adminBannedDiv) adminBannedDiv.innerHTML = '';
        }


        currentFeedScope = 'all';
        setFeedTabActive();
        loadFeed();
        loadProfile(currentUser.id);
    } else {
        authSection.classList.remove('hidden');
        appSection.classList.add('hidden');
        currentUserSpan.textContent = '';
        logoutBtn.classList.add('hidden');
    }
}

function setFeedTabActive() {
    feedAllBtn.classList.toggle('active', currentFeedScope === 'all');
    feedFollowingBtn.classList.toggle('active', currentFeedScope === 'following');
}

async function api(path, options = {}) {
    const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        ...options
    });
    if (!res.ok) {
        const msg = await res.json().catch(() => ({}));
        throw new Error(msg.message || 'Request failed');
    }
    return res.json();
}

// Init: check session

(async function init() {
    try {
        const me = await api('/api/auth/me', { method: 'GET' });
        currentUser = me;
    } catch {
        currentUser = null;
    }
    showApp();
})();

//  Auth

document
    .getElementById('register-form')
    .addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('reg-username').value.trim();
        const name = document.getElementById('reg-name').value.trim();
        const password = document.getElementById('reg-password').value;

        try {
            const user = await api('/api/auth/register', {
                method: 'POST',
                body: JSON.stringify({ username, name, password })
            });
// get full user including is_admin
            const me = await api('/api/auth/me', { method: 'GET' });
            currentUser = me;
            showApp();

        } catch (err) {
            alert(err.message);
        }
    });

document
    .getElementById('login-form')
    .addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('login-username').value.trim();
        const password = document.getElementById('login-password').value;

        try {
            const user = await api('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({ username, password })
            });
            const me = await api('/api/auth/me', { method: 'GET' });
            currentUser = me;
            showApp();

        } catch (err) {
            alert(err.message);
        }
    });

logoutBtn.addEventListener('click', async () => {
    try {
        await api('/api/auth/logout', { method: 'POST' });
    } catch {}
    currentUser = null;
    showApp();
});

//  Feed tabs

feedAllBtn.addEventListener('click', () => {
    currentFeedScope = 'all';
    setFeedTabActive();
    loadFeed();
});

feedFollowingBtn.addEventListener('click', () => {
    currentFeedScope = 'following';
    setFeedTabActive();
    loadFeed();
});

//  Posts & feed

async function loadFeed() {
    feedDiv.innerHTML = 'Loading...';
    try {
        const url =
            currentFeedScope === 'following'
                ? '/api/posts?scope=following'
                : '/api/posts';
        const posts = await api(url, { method: 'GET' });
        renderFeed(posts);
    } catch (err) {
        feedDiv.textContent = err.message;
    }
}

function renderFeed(posts) {
    if (!posts.length) {
        feedDiv.innerHTML =
            currentFeedScope === 'following'
                ? '<p class="muted">No posts from people you follow yet.</p>'
                : '<p class="muted">No posts yet. Be the first to post something!</p>';
        return;
    }
    feedDiv.innerHTML = '';

    posts.forEach((post) => {
        const div = document.createElement('div');
        div.className = 'post';
        div.dataset.postId = post.id;

        const isMine = currentUser && post.author_id === currentUser.id;

        div.innerHTML = `
      <div class="post-header">
        <img class="avatar small" src="${getAvatarUrl(
            post.avatar_url,
            post.username
        )}" alt="avatar">
        <div class="post-header-main">
          <span class="post-username" data-user-id="${post.author_id}">@${post.username}</span>
          <span class="post-meta">${new Date(
            post.created_at
        ).toLocaleString()}</span>
        </div>
      </div>
      <div class="post-content">${escapeHtml(post.content)}</div>
      <div class="post-actions">
  <button class="small like-btn" data-liked="${post.likedByMe ? 1 : 0}">
    ${post.likedByMe ? '❤️' : '🤍'} ${post.likeCount}
  </button>
  <button class="small comments-toggle">
    💬 Comments (${post.commentCount})
  </button>
  ${
            isMine
                ? '<button class="small danger delete-post-btn">Delete</button>'
                : '<button class="small secondary post-report-btn">Report</button>'
        }
</div>
      <div class="comments hidden">
        <div class="comments-list"></div>
        <form class="comment-form" data-post-id="${post.id}">
          <input type="hidden" name="parentId" value="" />
          <input type="text" name="content" placeholder="Write a comment..." />
        </form>
      </div>
    `;

        feedDiv.appendChild(div);
    });
}

function escapeHtml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

// Create post
document.getElementById('post-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const content = document.getElementById('post-content').value.trim();
    if (!content) return;
    try {
        await api('/api/posts', {
            method: 'POST',
            body: JSON.stringify({ content })
        });
        document.getElementById('post-content').value = '';
        await loadFeed();
    } catch (err) {
        alert(err.message);
    }
});
feedDiv.addEventListener('click', async (e) => {
    const postDiv = e.target.closest('.post');
    if (!postDiv) return;
    const postId = postDiv.dataset.postId;

    // If click is inside a comment, grab info once
    const commentNode = e.target.closest('.comment-node');
    const commentId = commentNode ? commentNode.dataset.commentId : null;

    // Open profile
    if (e.target.classList.contains('post-username')) {
        const userId = e.target.dataset.userId;
        loadProfile(userId);
        return;
    }

    // Like post
    if (e.target.classList.contains('like-btn')) {
        try {
            await api(`/api/posts/${postId}/like`, { method: 'POST' });
            await loadFeed();
        } catch (err) {
            alert(err.message);
        }
        return;
    }

    // Report post
    if (e.target.classList.contains('post-report-btn')) {
        const reason = prompt('Why are you reporting this post? (optional)');
        try {
            await api(`/api/posts/${postId}/report`, {
                method: 'POST',
                body: JSON.stringify({ reason: reason || '' })
            });
            alert('Post reported to admins.');
        } catch (err) {
            alert(err.message);
        }
        return;
    }

    // Toggle comments
    if (e.target.classList.contains('comments-toggle')) {
        const commentsBlock = postDiv.querySelector('.comments');
        commentsBlock.classList.toggle('hidden');
        if (!commentsBlock.classList.contains('hidden')) {
            const list = commentsBlock.querySelector('.comments-list');
            loadComments(postId, list);
        }
        return;
    }

    // Delete post
    if (e.target.classList.contains('delete-post-btn')) {
        if (!confirm('Delete this post?')) return;
        try {
            await api(`/api/posts/${postId}`, { method: 'DELETE' });
            await loadFeed();
        } catch (err) {
            alert(err.message);
        }
        return;
    }

    // From here: comment actions only
    if (!commentId) return;

    // Like comment
    if (e.target.classList.contains('comment-like-btn')) {
        try {
            await api(`/api/comments/${commentId}/like`, { method: 'POST' });
            const list = postDiv.querySelector('.comments-list');
            await loadComments(postId, list);
            await loadFeed();
        } catch (err) {
            alert(err.message);
        }
        return;
    }

    // Reply to comment
    if (e.target.classList.contains('comment-reply-btn')) {
        const commentsSection = postDiv.querySelector('.comments');
        const form = commentsSection.querySelector('.comment-form');
        const parentHidden = form.querySelector('input[name="parentId"]');
        const input = form.querySelector('input[name="content"]');
        const username = commentNode.dataset.username;

        parentHidden.value = commentId;
        input.placeholder = `Reply to @${username} (Esc to cancel)...`;
        input.focus();
        return;
    }

    // Report comment
    if (e.target.classList.contains('comment-report-btn')) {
        const reason = prompt('Why are you reporting this comment? (optional)');
        try {
            await api(`/api/comments/${commentId}/report`, {
                method: 'POST',
                body: JSON.stringify({ reason: reason || '' })
            });
            alert('Comment reported to admins.');
        } catch (err) {
            alert(err.message);
        }
        return;
    }

    // Delete comment
    if (e.target.classList.contains('comment-delete-btn')) {
        if (!confirm('Delete this comment?')) return;
        try {
            await api(`/api/comments/${commentId}`, { method: 'DELETE' });
            const list = postDiv.querySelector('.comments-list');
            await loadComments(postId, list);
            await loadFeed();
        } catch (err) {
            alert(err.message);
        }
        return;
    }
});



// Handle comment form submit (top-level or reply)
feedDiv.addEventListener('submit', async (e) => {
    if (!e.target.classList.contains('comment-form')) return;
    e.preventDefault();
    const form = e.target;
    const postId = form.dataset.postId;
    const input = form.elements['content'];
    const parentId = form.elements['parentId'].value || null;
    const content = input.value.trim();
    if (!content) return;

    try {
        await api(`/api/posts/${postId}/comments`, {
            method: 'POST',
            body: JSON.stringify({ content, parentId })
        });
        input.value = '';
        form.elements['parentId'].value = '';
        input.placeholder = 'Write a comment...';

        const list = form
            .closest('.comments')
            .querySelector('.comments-list');
        await loadComments(postId, list);
        await loadFeed();
    } catch (err) {
        alert(err.message);
    }
});

// Esc to cancel reply
feedDiv.addEventListener('keydown', (e) => {
    if (
        e.key === 'Escape' &&
        e.target.tagName === 'INPUT' &&
        e.target.closest('.comment-form')
    ) {
        const form = e.target.closest('.comment-form');
        form.elements['parentId'].value = '';
        e.target.placeholder = 'Write a comment...';
    }
});

// Load comments, build tree

async function loadComments(postId, container) {
    container.innerHTML = 'Loading...';
    try {
        const comments = await api(`/api/posts/${postId}/comments`, {
            method: 'GET'
        });
        if (!comments.length) {
            container.innerHTML = '<p class="muted">No comments yet.</p>';
            return;
        }

        // Build tree
        const byId = {};
        comments.forEach((c) => {
            byId[c.id] = { ...c, children: [] };
        });
        const roots = [];
        comments.forEach((c) => {
            if (c.parent_id && byId[c.parent_id]) {
                byId[c.parent_id].children.push(byId[c.id]);
            } else {
                roots.push(byId[c.id]);
            }
        });

        container.innerHTML = '';
        roots.forEach((root) => renderCommentNode(root, container, 0, null));
    } catch (err) {
        container.textContent = err.message;
    }
}

function renderCommentNode(node, container, level, parentUsername) {
    const div = document.createElement('div');
    div.className = 'comment-node';
    div.dataset.commentId = node.id;
    div.dataset.username = node.username;

    // bigger indent for deeper levels
    div.style.marginLeft = `${level * 20}px`;

    const isMine = currentUser && node.author_id === currentUser.id;
    const canDelete =
        currentUser && (node.author_id === currentUser.id || currentUser.is_admin);
    const likeCount =
        typeof node.likeCount === 'number' && !isNaN(node.likeCount)
            ? node.likeCount
            : 0;

    div.innerHTML = `
  <div class="comment-header">
    <img class="avatar tiny" src="${getAvatarUrl(
        node.avatar_url,
        node.username
    )}" alt="avatar">
    <span class="comment-author">@${node.username}</span>
    <span class="post-meta">${new Date(
        node.created_at
    ).toLocaleString()}</span>
  </div>
  <div class="comment-body">
    ${
        parentUsername
            ? `<div class="muted" style="font-size:0.75rem;">Replying to @${parentUsername}</div>`
            : ''
    }
    ${escapeHtml(node.content)}
  </div>
  <div class="comment-actions">
    <button class="small comment-like-btn">
      ${node.likedByMe ? '💙' : '🤍'} ${likeCount}
    </button>
    <button class="small secondary comment-reply-btn">Reply</button>
    <button class="small secondary comment-report-btn">Report</button>
    ${
        canDelete
            ? '<button class="small danger comment-delete-btn">Delete</button>'
            : ''
    }
  </div>
`;

    container.appendChild(div);

    // Render children one level deeper, pass current username
    if (node.children && node.children.length) {
        node.children.forEach((child) =>
            renderCommentNode(child, container, level + 1, node.username)
        );
    }
}


//  Profiles & follow & likes

async function loadProfile(userId) {
    profilePanel.innerHTML = 'Loading...';
    try {
        const profile = await api(`/api/users/${userId}`, { method: 'GET' });
        const isMe = currentUser && currentUser.id === profile.id;

        profilePanel.innerHTML = `
      <div class="profile-header">
        <img class="avatar large" src="${getAvatarUrl(
            profile.avatar_url,
            profile.username
        )}" alt="avatar">
        <div>
          <h3>@${profile.username}</h3>
          <p> ${profile.name || ''}</p>
        </div>
      </div>
      <div class="profile-bio">
        <strong>Bio:</strong> ${profile.bio || '<span class="muted">No bio yet.</span>'}
      </div>
      <div class="profile-stats">
        <span class="profile-stat">${profile.postCount} posts</span>
        <span class="profile-stat link" id="followers-count" data-user-id="${
            profile.id
        }">${profile.followerCount} followers</span>
        <span class="profile-stat link" id="following-count" data-user-id="${
            profile.id
        }">${profile.followingCount} following</span>
      </div>
      <div id="follow-lists"></div>
      ${
            isMe
                ? `<button id="edit-profile-toggle" class="small">Edit profile</button>
             <form id="edit-profile-form" class="hidden" style="margin-top:8px;">
               <input type="text" id="edit-name" placeholder="Name" value="${
                    profile.name || ''
                }" />
               <textarea id="edit-bio" rows="3" placeholder="Bio">${
                    profile.bio || ''
                }</textarea>
               <input type="url" id="edit-avatar" placeholder="Avatar image URL" value="${
                    profile.avatar_url || ''
                }" />
               <button type="submit" class="small">Save</button>
             </form>`
                : `<div id="profile-actions">
           <button id="follow-btn" class="small ${
                    profile.isFollowing ? 'secondary' : ''
                }">
             ${profile.isFollowing ? 'Unfollow' : 'Follow'}
           </button>
           <button id="report-user-btn" class="small secondary">Report user</button>
         </div>`

        }
      <h4 style="margin-top:14px;">Recent posts</h4>
      <div id="profile-posts"></div>
      ${
            isMe
                ? `<h4 style="margin-top:14px;">Posts you liked</h4>
             <div id="liked-posts"></div>
             <h4 style="margin-top:14px;">Comments you liked</h4>
             <div id="liked-comments"></div>`
                : ''
        }
    `;

        // Followers/following click actions
        document
            .getElementById('followers-count')
            .addEventListener('click', () => loadFollowList(profile.id, 'followers'));
        document
            .getElementById('following-count')
            .addEventListener('click', () => loadFollowList(profile.id, 'following'));

        if (isMe) {
            const toggleBtn = document.getElementById('edit-profile-toggle');
            const form = document.getElementById('edit-profile-form');
            toggleBtn.addEventListener('click', () => {
                form.classList.toggle('hidden');
            });

            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const name = document.getElementById('edit-name').value.trim();
                const bio = document.getElementById('edit-bio').value.trim();
                const avatarUrl = document.getElementById('edit-avatar').value.trim();
                try {
                    const updated = await api('/api/users/me', {
                        method: 'PATCH',
                        body: JSON.stringify({ name, bio, avatarUrl })
                    });
                    currentUser = { ...currentUser, name: updated.name, avatar_url: updated.avatar_url };
                    await loadProfile(userId);
                } catch (err) {
                    alert(err.message);
                }
            });

            loadMyLikedPosts();
            loadMyLikedComments();
        } else {
            const followBtn = document.getElementById('follow-btn');
            followBtn.addEventListener('click', async () => {
                try {
                    await api(`/api/users/${userId}/follow`, { method: 'POST' });
                    await loadProfile(userId);
                    await loadFeed();
                } catch (err) {
                    alert(err.message);
                }
            });
            const reportBtn = document.getElementById('report-user-btn');
            if (reportBtn) {
                reportBtn.addEventListener('click', async () => {
                    const reason = prompt('Why are you reporting this user? (optional)');
                    try {
                        await api(`/api/users/${userId}/report`, {
                            method: 'POST',
                            body: JSON.stringify({ reason: reason || '' })
                        });
                        alert('User reported to admins.');
                    } catch (err) {
                        alert(err.message);
                    }
                });
            }

            // Admin: ban/unban user from profile
            if (currentUser && currentUser.is_admin) {
                const actionsDiv = document.getElementById('profile-actions');
                if (actionsDiv) {
                    const banBtn = document.createElement('button');
                    banBtn.id = 'ban-user-btn';
                    banBtn.className = 'small danger';
                    banBtn.textContent = profile.is_banned ? 'Unban user' : 'Ban user';
                    actionsDiv.appendChild(banBtn);

                    banBtn.addEventListener('click', async () => {
                        const endpoint = profile.is_banned
                            ? `/api/admin/users/${userId}/unban`
                            : `/api/admin/users/${userId}/ban`;

                        if (
                            !confirm(
                                profile.is_banned
                                    ? 'Unban this user?'
                                    : 'Ban this user? They will not be able to log in.'
                            )
                        ) {
                            return;
                        }

                        try {
                            await api(endpoint, { method: 'POST' });
                            await loadProfile(userId);
                        } catch (err) {
                            alert(err.message);
                        }
                    });
                }
            }

        }

        loadProfilePosts(userId);
    } catch (err) {
        profilePanel.textContent = err.message;
    }
}

async function loadFollowList(userId, type) {
    const container = document.getElementById('follow-lists');
    container.innerHTML = 'Loading...';

    const url =
        type === 'followers'
            ? `/api/users/${userId}/followers`
            : `/api/users/${userId}/following`;

    try {
        const list = await api(url, { method: 'GET' });
        if (!list.length) {
            container.innerHTML =
                type === 'followers'
                    ? '<p class="muted">No followers yet.</p>'
                    : '<p class="muted">Not following anyone yet.</p>';
            return;
        }

        container.innerHTML = `<div class="follow-list"><strong>${
            type === 'followers' ? 'Followers' : 'Following'
        }:</strong></div>`;
        const listDiv = document.createElement('div');
        container.appendChild(listDiv);

        list.forEach((u) => {
            const item = document.createElement('div');
            item.className = 'follow-item';
            item.dataset.userId = u.id;
            item.innerHTML = `
        <img class="avatar tiny" src="${getAvatarUrl(
                u.avatar_url,
                u.username
            )}" alt="avatar">
        <span class="follow-name">@${u.username}</span>
        <span class="follow-secondary">${u.name || ''}${
                u.isFollowing ? ' · you follow' : ''
            }</span>
      `;
            item.addEventListener('click', () => loadProfile(u.id));
            listDiv.appendChild(item);
        });
    } catch (err) {
        container.textContent = err.message;
    }
}

async function loadProfilePosts(userId) {
    const container = document.getElementById('profile-posts');
    if (!container) return;
    container.innerHTML = 'Loading...';
    try {
        const posts = await api(`/api/users/${userId}/posts`, { method: 'GET' });
        if (!posts.length) {
            container.innerHTML = '<p class="muted">No posts yet.</p>';
            return;
        }
        container.innerHTML = '';
        posts.forEach((post) => {
            const div = document.createElement('div');
            div.className = 'profile-post';
            div.innerHTML = `
        <div class="profile-post-content">${escapeHtml(post.content)}</div>
        <div class="profile-post-meta">
          <span>${new Date(post.created_at).toLocaleString()}</span>
          <span>❤️ ${post.likeCount} · 💬 ${post.commentCount}</span>
        </div>
      `;
            container.appendChild(div);
        });
    } catch (err) {
        container.textContent = err.message;
    }
}

async function loadMyLikedPosts() {
    const container = document.getElementById('liked-posts');
    if (!container) return;
    container.innerHTML = 'Loading...';
    try {
        const posts = await api('/api/users/me/likes/posts', { method: 'GET' });
        if (!posts.length) {
            container.innerHTML = '<p class="muted">You haven’t liked any posts yet.</p>';
            return;
        }
        container.innerHTML = '';
        posts.forEach((p) => {
            const div = document.createElement('div');
            div.className = 'profile-post';
            div.innerHTML = `
        <div class="profile-post-content">${escapeHtml(p.content)}</div>
        <div class="profile-post-meta">
          <span>by @${p.username}</span>
          <span>${new Date(p.created_at).toLocaleString()}</span>
        </div>
      `;
            container.appendChild(div);
        });
    } catch (err) {
        container.textContent = err.message;
    }
}

async function loadMyLikedComments() {
    const container = document.getElementById('liked-comments');
    if (!container) return;
    container.innerHTML = 'Loading...';
    try {
        const comments = await api('/api/users/me/likes/comments', {
            method: 'GET'
        });
        if (!comments.length) {
            container.innerHTML =
                '<p class="muted">You haven’t liked any comments yet.</p>';
            return;
        }
        container.innerHTML = '';
        comments.forEach((c) => {
            const div = document.createElement('div');
            div.className = 'profile-post';
            div.innerHTML = `
        <div class="profile-post-content">On @${c.username}'s comment: ${escapeHtml(
                c.content
            )}</div>
        <div class="profile-post-meta">
          <span>${new Date(c.created_at).toLocaleString()}</span>
          <span>post #${c.post_id}</span>
        </div>
      `;
            container.appendChild(div);
        });
    } catch (err) {
        container.textContent = err.message;
    }
}
async function loadAdminBanned() {
    if (!adminBannedDiv) return;
    adminBannedDiv.innerHTML = 'Loading...';
    try {
        const users = await api('/api/admin/users/banned', { method: 'GET' });
        if (!users.length) {
            adminBannedDiv.innerHTML = '<p class="muted">No banned users.</p>';
            return;
        }
        adminBannedDiv.innerHTML = '';
        users.forEach((u) => {
            const div = document.createElement('div');
            div.className = 'profile-post';
            div.innerHTML = `
        <div class="profile-post-content">
          <img class="avatar tiny" src="${getAvatarUrl(
                u.avatar_url,
                u.username
            )}" alt="avatar" style="margin-right:6px;">
          <span class="link admin-user-link" data-user-id="${u.id}">
            @${u.username}
          </span>
          <span class="muted"> ${u.name || ''}</span><br/>
          <span class="muted">Banned account · joined ${new Date(
                u.created_at
            ).toLocaleDateString()}</span>
        </div>
        <div style="margin-top:4px; display:flex; gap:6px;">
          <button class="small secondary admin-unban-user-btn" data-user-id="${u.id}">
            Unban
          </button>
        </div>
      `;
            adminBannedDiv.appendChild(div);
        });
    } catch (err) {
        adminBannedDiv.textContent = err.message;
    }
}

async function loadAdminReports() {
    if (!adminReportsDiv) return;
    adminReportsDiv.innerHTML = 'Loading...';
    try {
        const reports = await api('/api/admin/reports?status=open', {
            method: 'GET'
        });
        if (!reports.length) {
            adminReportsDiv.innerHTML = '<p class="muted">No open reports.</p>';
            return;
        }
        adminReportsDiv.innerHTML = '';
        reports.forEach((r) => {
            const div = document.createElement('div');
            div.className = 'profile-post';
            div.innerHTML = `
    <div class="profile-post-content">
      <strong>Report #${r.id}</strong><br/>
      Reporter:
        <span class="link admin-user-link" data-user-id="${r.reporter_id}">
          @${r.reporter_username}
        </span><br/>
      Reported:
        <span class="link admin-user-link" data-user-id="${r.reported_id}">
          @${r.reported_username}
        </span><br/>
      ${
                r.comment_id
                    ? `Comment #${r.comment_id}: ${escapeHtml(r.comment_content || '')}`
                    : 'Profile / post report'
            }<br/>
      Reason: ${escapeHtml(r.reason || '')}
    </div>
    <div class="profile-post-meta">
      <span>${new Date(r.created_at).toLocaleString()}</span>
      <span>Status: ${r.status}</span>
    </div>
    <div style="margin-top:4px; display:flex; gap:6px; flex-wrap:wrap;">
      ${
                r.comment_id
                    ? `<button class="small danger admin-delete-comment-btn" data-comment-id="${r.comment_id}" data-report-id="${r.id}">Delete comment</button>`
                    : ''
            }
      <button class="small secondary admin-mark-resolved-btn" data-report-id="${r.id}">Mark resolved</button>
      <button class="small danger admin-ban-user-btn" data-user-id="${r.reported_id}" data-report-id="${r.id}">
        Ban user
      </button>
    </div>
  `;
            adminReportsDiv.appendChild(div);
        });

    } catch (err) {
        adminReportsDiv.textContent = err.message;
    }
}

// Handle clicks in admin panel
if (adminCard) {
    adminCard.addEventListener('click', async (e) => {
        // open reporter / reported / banned user profile
        if (e.target.classList.contains('admin-user-link')) {
            const userId = e.target.dataset.userId;
            if (userId) loadProfile(userId);
            return;
        }

        // Unban from banned list
        if (e.target.classList.contains('admin-unban-user-btn')) {
            const userId = e.target.dataset.userId;
            if (!userId) return;
            if (!confirm('Unban this user?')) return;
            try {
                await api(`/api/admin/users/${userId}/unban`, { method: 'POST' });
                await loadAdminBanned();
                await loadFeed(); // refresh feed in case something changes later
            } catch (err) {
                alert(err.message);
            }
            return;
        }

        const reportId = e.target.dataset.reportId;

        if (e.target.classList.contains('admin-delete-comment-btn')) {
            const commentId = e.target.dataset.commentId;
            if (!confirm('Delete this comment?')) return;
            try {
                await api(`/api/comments/${commentId}`, { method: 'DELETE' });
                await api(`/api/admin/reports/${reportId}/status`, {
                    method: 'PATCH',
                    body: JSON.stringify({ status: 'resolved' })
                });
                await loadAdminReports();
                await loadFeed();
            } catch (err) {
                alert(err.message);
            }
            return;
        }

        if (e.target.classList.contains('admin-ban-user-btn')) {
            const userId = e.target.dataset.userId;
            if (!confirm('Ban this user?')) return;
            try {
                await api(`/api/admin/users/${userId}/ban`, { method: 'POST' });
                await api(`/api/admin/reports/${reportId}/status`, {
                    method: 'PATCH',
                    body: JSON.stringify({ status: 'resolved' })
                });
                await loadAdminReports();
                await loadFeed();
            } catch (err) {
                alert(err.message);
            }
            return;
        }
    });
}
