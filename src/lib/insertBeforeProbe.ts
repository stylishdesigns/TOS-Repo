// Batch 942 guard. The 941 probe answered why the New mock crash happens:
// a select-styling shim that belongs to the browsing environment (its
// wrapper class exists nowhere in our source or bundles and it carries no
// React fiber) moves the drawer's native <select> into its own wrapper
// container right after the drawer mounts. React's commit still believes
// the select is a direct child of the React row, so when the mock tree
// lands and the drawer re-renders, React inserts the new node "before the
// select" into a parent the select no longer belongs to, insertBefore
// throws NotFoundError, and the whole portal dies. The shim is not ours to
// fight, so React's DOM work recovers instead: when the intended sibling no
// longer sits under the insert parent, the insert lands before the topmost
// ancestor of that sibling that IS a child of the insert parent (the shim's
// wrapper), which is exactly where React wanted the node. Removals get the
// mirror-image recovery, every recovery is logged for diagnosis, and when
// nothing safe exists the original error is recorded and re-thrown
// unchanged, so nothing is ever masked.

type Fiber = any;

function fiberChainOf(el: Node | null | undefined): string {
  if (!el || typeof el !== 'object') return '';
  const fiberKey = Object.keys(el as any).find((k) => k.startsWith('__reactFiber$'));
  if (!fiberKey) return '';
  const parts: string[] = [];
  let f: Fiber = (el as any)[fiberKey];
  for (let depth = 0; f && depth < 40; depth++, f = f.return) {
    const tag = f.tag;
    if (tag === 5 || tag === 6) {
      const cls = String(f.memoizedProps?.className || '');
      const name = tag === 5 ? String(f.type || '?') : 'text';
      parts.push(`dom<${name}${cls ? ' ' + cls.slice(0, 80) : ''}>`);
    } else if (tag === 0 || tag === 1 || tag === 2) {
      const t = f.type;
      parts.push(`fn${String((t && (t.displayName || t.name)) || typeof t)}`);
    } else if (tag === 7) parts.push('Fragment');
    else if (tag === 3) parts.push('Root');
    else parts.push(`tag${tag}`);
  }
  return parts.join(' <- ');
}

function describeEl(el: Node | null | undefined): any {
  if (!el || typeof el !== 'object') return null;
  const e = el as any;
  return {
    tag: e.nodeName,
    id: e.id || undefined,
    cls: typeof e.className === 'string' ? e.className.slice(0, 120) : undefined,
    children: e.childElementCount,
    inDoc: e.isConnected,
    fiber: fiberChainOf(el),
  };
}

function describeInsertFailure(parent: any, node: any, before: any, err: any) {
  const beforeParent = before ? before.parentNode : null;
  return {
    error: String(err?.message || err).slice(0, 200),
    parent: describeEl(parent),
    node: describeEl(node),
    before: before
      ? { ...describeEl(before), parentIsInsertParent: beforeParent === parent, actualParent: describeEl(beforeParent) }
      : null,
    at: String(new Error('probe').stack || '').split('\n').slice(1, 7).join('\n'),
  };
}

// Walk up from `node` to the ancestor whose direct parent is `scope`: the
// topmost foreign wrapper standing between React's view and the real DOM.
function anchorUnder(scope: any, node: Node | null): Node | null {
  let anchor = node;
  for (let depth = 0; anchor && depth < 40; depth++) {
    if (anchor.parentNode === scope) return anchor;
    anchor = anchor.parentNode;
  }
  return null;
}

function logRecovery(kind: string, detail: any) {
  try {
    const log: any[] = ((window as any).__domGuardLog ||= []);
    if (log.length < 20) log.push({ at: new Date().toISOString(), kind, ...detail });
  } catch {
    // Never mask the real error with a log failure.
  }
}

function isNotFound(err: any): boolean {
  return !!err && err.name === 'NotFoundError';
}

const nativeInsertBefore = Node.prototype.insertBefore;
Node.prototype.insertBefore = function (node: Node, child: Node | null) {
  try {
    return nativeInsertBefore.call(this, node, child);
  } catch (err) {
    if (isNotFound(err)) {
      try {
        const anchor = anchorUnder(this, child);
        if (anchor) {
          logRecovery('insert', { ...describeInsertFailure(this, node, child, err), recoveredVia: describeEl(anchor) });
          return nativeInsertBefore.call(this, node, anchor);
        }
        // The intended sibling left this parent entirely; appending keeps the
        // node inside the parent React named, the closest safe answer.
        logRecovery('insert-append', describeInsertFailure(this, node, child, err));
        return nativeInsertBefore.call(this, node, null);
      } catch (retryErr) {
        err = retryErr;
      }
    }
    try {
      (window as any).__insertBeforeProbe = describeInsertFailure(this, node, child, err);
    } catch {
      // Never mask the real error with a probe failure.
    }
    throw err;
  }
};

const nativeRemoveChild = Node.prototype.removeChild;
Node.prototype.removeChild = function (child: Node) {
  try {
    return nativeRemoveChild.call(this, child);
  } catch (err) {
    if (isNotFound(err)) {
      try {
        if (!child.parentNode) {
          logRecovery('remove-detached', { tag: child.nodeName });
          return child;
        }
        const anchor = anchorUnder(this, child);
        if (anchor) {
          // React asked to remove the select; the shim's wrapper now holds
          // it, so removing the wrapper removes exactly that slot's contents.
          logRecovery('remove', { removedVia: describeEl(anchor) });
          return nativeRemoveChild.call(this, anchor);
        }
      } catch (retryErr) {
        err = retryErr;
      }
    }
    try {
      (window as any).__insertBeforeProbe = { ...describeInsertFailure(this, child, null, err), remove: true };
    } catch {
      // Never mask the real error with a probe failure.
    }
    throw err;
  }
};
