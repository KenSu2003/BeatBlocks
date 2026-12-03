export function viewFromUrl(url) {
  const view = url.searchParams.get('view');
  if (view === 'board' || view === 'game' || view === 'studio') return view;
  if (url.hash === '#game') return 'game';
  if (url.hash === '#sequencer') return 'board';
  return 'studio';
}

export function urlForView(current, view) {
  const url = new URL(current);
  if (url.protocol === 'file:') {
    url.hash = { studio: '', board: 'sequencer', game: 'game' }[view];
    return url;
  }
  if (view === 'studio') url.searchParams.delete('view');
  else url.searchParams.set('view', view);
  if (url.hash === '#game' || url.hash === '#sequencer') url.hash = '';
  return url;
}
