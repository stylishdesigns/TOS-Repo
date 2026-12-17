// Batch 941 diagnostic: React's commit phase can hit NotFoundError inside
// insertBefore when the DOM and React's fiber tree disagree about where a
// node lives. When that happens the plain error says nothing about WHICH part
// of the page broke. This probe wraps the DOM method so the crash report
// carries the exact insert parent, the inserted node and the intended
// sibling, each with its React fiber chain (component names and host class
// names) that pinpoints the JSX on both sides of the mismatch. It stays
// silent unless an insertBefore actually throws, so normal commits pay one
// try/catch and nothing more.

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

const nativeInsertBefore = Node.prototype.insertBefore;
Node.prototype.insertBefore = function (node: Node, child: Node | null) {
  try {
    return nativeInsertBefore.call(this, node, child);
  } catch (err) {
    try {
      (window as any).__insertBeforeProbe = describeInsertFailure(this, node, child, err);
    } catch {
      // Never mask the real error with a probe failure.
    }
    throw err;
  }
};
