const transitions = {
  order: {
    draft: ['pending_payment', 'cancelled'],
    pending_payment: ['paid', 'cancelled'],
    paid: ['in_progress', 'refund_requested', 'disputed', 'cancelled'],
    in_progress: ['delivered', 'refund_requested', 'disputed'],
    delivered: ['completed', 'refund_requested', 'disputed'],
    completed: ['refund_requested', 'disputed'],
    refund_requested: ['partially_refunded', 'refunded', 'disputed'],
    partially_refunded: ['refunded', 'disputed'],
    disputed: ['in_progress', 'partially_refunded', 'refunded', 'completed'],
    refunded: []
  },
  listing: {
    draft: ['submitted', 'archived'],
    submitted: ['under_review', 'rejected'],
    under_review: ['published', 'rejected'],
    published: ['suspended', 'archived'],
    rejected: ['draft', 'submitted'],
    suspended: ['published', 'archived'],
    archived: []
  },
  vendor: {
    pending: ['under_review', 'rejected'],
    under_review: ['approved', 'rejected'],
    approved: ['suspended', 'offboarded'],
    rejected: ['pending'],
    suspended: ['approved', 'offboarded'],
    offboarded: []
  },
  payment: {
    pending: ['authorized', 'paid', 'failed', 'cancelled'],
    authorized: ['paid', 'failed', 'cancelled'],
    paid: ['partially_refunded', 'refunded'],
    partially_refunded: ['refunded'],
    failed: [],
    cancelled: [],
    refunded: []
  }
};

export function canTransition(entity, from, to) {
  return Boolean(transitions[entity]?.[from]?.includes(to));
}

export function assertTransition(entity, from, to) {
  if (!canTransition(entity, from, to)) {
    throw new Error(`invalid ${entity} transition: ${from} -> ${to}`);
  }
  return to;
}

export function getTransitions(entity, state) {
  return [...(transitions[entity]?.[state] ?? [])];
}
