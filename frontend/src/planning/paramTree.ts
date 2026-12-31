// Hierarchical parameter tree built from parameter names (segment trie over
// '_') plus optional caller metadata groups. Rows are carried by reference
// so list-view data (value, metadata, choices) is preserved through search.

export interface ParamTreeRow {
  name: string;
  metadata?: { description?: string; units?: string };
  [key: string]: unknown;
}

export interface ParamTreeNode {
  label: string;
  prefix: string;
  children: ParamTreeNode[];
  rows: ParamTreeRow[];
  count: number;
}

export function buildParameterTree(rows: readonly ParamTreeRow[]): ParamTreeNode {
  const root: ParamTreeNode = { label: '', prefix: '', children: [], rows: [], count: rows.length };
  for (const row of rows) {
    const segments = row.name.split('_').filter(Boolean);
    let node = root;
    const path: string[] = [];
    for (const seg of segments.slice(0, -1)) {
      path.push(seg);
      const prefix = path.join('_');
      let child = node.children.find((c) => c.label === seg);
      if (!child) {
        child = { label: seg, prefix, children: [], rows: [], count: 0 };
        node.children.push(child);
      }
      child.count++;
      node = child;
    }
    node.rows.push(row);
  }
  const sortNode = (n: ParamTreeNode) => {
    n.children.sort((a, b) => a.label.localeCompare(b.label));
    n.rows.sort((a, b) => a.name.localeCompare(b.name));
    n.children.forEach(sortNode);
  };
  sortNode(root);
  return root;
}

export function flattenParameterTree(root: ParamTreeNode): ParamTreeRow[] {
  const out: ParamTreeRow[] = [...root.rows];
  for (const child of root.children) out.push(...flattenParameterTree(child));
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function searchParameterTree(root: ParamTreeNode, query: string): { tree: ParamTreeNode; rows: ParamTreeRow[] } {
  const term = query.trim().toLowerCase();
  if (!term) return { tree: root, rows: flattenParameterTree(root) };
  const matches = (row: ParamTreeRow) =>
    row.name.toLowerCase().includes(term) ||
    (row.metadata?.description ?? '').toLowerCase().includes(term) ||
    (row.metadata?.units ?? '').toLowerCase().includes(term);
  const prune = (node: ParamTreeNode): ParamTreeNode | null => {
    const rows = node.rows.filter(matches);
    const children = node.children.map(prune).filter((c): c is ParamTreeNode => c !== null);
    if (!rows.length && !children.length) return null;
    return { ...node, rows, children, count: rows.length + children.reduce((a, c) => a + c.count, 0) };
  };
  const tree = prune(root) ?? { ...root, rows: [], children: [], count: 0 };
  return { tree, rows: flattenParameterTree(tree) };
}

export function treePrefixes(root: ParamTreeNode): string[] {
  const out: string[] = [];
  const walk = (n: ParamTreeNode) => {
    if (n.prefix) out.push(n.prefix);
    n.children.forEach(walk);
  };
  walk(root);
  return out.sort();
}
