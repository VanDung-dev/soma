const inlineLimit = 500;
const idsPerLine = 8;

function inline(value) {
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`;
  if (value !== null && typeof value === 'object') return `{${inlineFields(value)}}`;
  return JSON.stringify(value);
}

function inlineFields(object) {
  return Object.entries(object).map(([key, value]) => `${JSON.stringify(key)}: ${inline(value)}`).join(', ');
}

function formatIds(ids) {
  const compact = inline(ids);
  if (compact.length <= inlineLimit) return compact;

  const rows = [];
  for (let index = 0; index < ids.length; index += idsPerLine) {
    rows.push(`        ${ids.slice(index, index + idsPerLine).map(id => JSON.stringify(id)).join(', ')}`);
  }
  return `[\n${rows.join(',\n')}\n      ]`;
}

function formatTarget(target) {
  const compact = inline(target);
  if (compact.length <= inlineLimit) return compact;

  const fields = Object.entries(target).map(([key, value]) => {
    const field = `      ${JSON.stringify(key)}: `;
    if (key === 'structure_ids') return field + formatIds(value);
    if (key === 'model' && inline(value).length > inlineLimit) {
      const { path, sha256, structure_ids, ...metadata } = value;
      const model = { path, ...(sha256 === undefined ? {} : { sha256 }), ...metadata };
      return `${field}{${inlineFields(model)}, "structure_ids": ${formatIds(structure_ids)}}`;
    }
    return field + inline(value);
  });
  return `{\n${fields.join(',\n')}\n    }`;
}

export function formatCatalog(catalog) {
  const fields = Object.entries(catalog).map(([key, value]) => {
    const field = `  ${JSON.stringify(key)}: `;
    if (key === 'groups' || key === 'targets') {
      const rows = value.map(record => `    ${key === 'targets' ? formatTarget(record) : inline(record)}`);
      return `${field}[\n${rows.join(',\n')}\n  ]`;
    }
    return field + inline(value);
  });
  return `{\n${fields.join(',\n')}\n}\n`;
}
