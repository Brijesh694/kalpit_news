import React from 'react';

const roleNames = { OWNER: 'Owner', EDITOR: 'Editor', VIEWER: 'Viewer' };

export default function UsersPage({ users }) {
  return (
    <div className="space-y-5">
      <h1 className="border-b-2 border-[#C9A227] pb-2 font-editorial text-2xl font-bold">Users</h1>
      <div className="vd-card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--divider)] bg-[var(--vd-surface-alt)] text-[var(--text-muted)]">
            <tr>
              <th scope="col" className="p-3">Username</th>
              <th scope="col" className="p-3">Role</th>
              <th scope="col" className="p-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--divider)]">
            {users.map((user) => (
              <tr key={user.id}>
                <th scope="row" className="p-3 font-semibold">{user.username}</th>
                <td className="p-3">{roleNames[user.role] || user.role}</td>
                <td className="p-3">{user.is_active ? 'Active' : 'Inactive'}</td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr><td colSpan={3} className="p-4 text-[var(--text-muted)]">No users found.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
