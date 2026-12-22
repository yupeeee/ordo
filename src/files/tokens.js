// Project IDs, browser draft slots and private save targets use independent tokens.
const fileToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('');
const isFileToken = (id) => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);

export { fileToken, isFileToken };
