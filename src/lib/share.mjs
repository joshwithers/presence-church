export function shareQrPath(path, format, campus = '') {
  const dir = path === '/' ? '' : path;
  const file = ['presence', ...path.split('/'), campus, 'qr'].filter(Boolean).join('-');
  return '/share-qr' + dir + '/' + file + '.' + format;
}
