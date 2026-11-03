/** Keep terminal states and their metadata consistent across goals and promises. */
export function commitmentStatusUpdate(status: 'active' | 'completed' | 'broken', now = new Date().toISOString()) {
  return {
    status,
    health: status === 'completed' ? 'completed' as const : 'on-track' as const,
    completedAt: status === 'completed' ? now : null,
    archivedAt: null,
  };
}
