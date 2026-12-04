import { createNativeDashboard } from '/design/dashboard.mjs';
import { createMapPanel, readMapPalette } from '/design/map-panel.js';

const search = document.querySelector('#search');
const table = document.querySelector('#table');
const status = document.querySelector('#status');
const source = document.querySelector('#source');
const { DashboardCanvasLayout, DashboardPrimitive } = createNativeDashboard(document);
const mapCredit = document.createElement('a');
mapCredit.href = '#source';
mapCredit.textContent = 'Planning area source and licence';
mapCredit.addEventListener('click', () => { areas.open = true; });
const mapPanel = createMapPanel(document, {
  title: 'Planning area boundaries', fitLabel: 'Fit all areas',
  onFit: () => resetMap(), credit: mapCredit,
});
mapPanel.element.dataset.selectionTarget = 'planning.map';
mapPanel.fit.disabled = true;
mapPanel.status.textContent = 'Loading planning area boundaries…';
const areas = DashboardPrimitive({
  kind: 'disclosure', title: 'Planning areas', headingId: 'planning-areas',
  ariaLabel: 'Planning areas', open: true, children: document.querySelector('#areas-content'),
});
const content = document.createDocumentFragment();
content.append(areas, mapPanel.element);
document.querySelector('#dashboard').replaceChildren(DashboardCanvasLayout({
  ariaLabel: 'Singapore planning area directory',
  title: DashboardPrimitive({ kind: 'heading', level: 1, children: 'Singapore planning areas' }),
  description: DashboardPrimitive({ kind: 'text', children: 'Master Plan 2019 · Indicative boundaries' }),
  children: DashboardPrimitive({ kind: 'container', columns: 2, children: content }),
}));
let resetMap;
let loading = false;

async function start() {
  if (!areas.open || loading) return;
  loading = true;
  try {
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = '/base-table.css';
    document.head.append(stylesheet);
    const [{ mountDataView }, { renderSvgView, svgGeometry }, response] = await Promise.all([
      import('/base-table.js'), import('/svg-view.mjs'), fetch('/areas.json'),
    ]);
    if (!response.ok) throw new Error('Planning areas are unavailable');
    const { features, attribution, sourceUrl, license, licenseUrl } = await response.json();
    const rows = features.map(({ id, properties }) => ({ id, cells: [properties.name, properties.region] }))
      .sort((left, right) => left.cells[0].localeCompare(right.cells[0], 'en-SG'));
    const polygons = new Map(features.map(({ id, geometry }) => [id, svgGeometry(geometry).polygons]));
    const allPolygons = [...polygons.values()].flat();
    const columns = [{ id: 'area', name: 'Area' }, { id: 'region', name: 'Region' }];
    let selectedRowId;

    function renderMap() {
      const name = rows.find(row => row.id === selectedRowId)?.cells[0];
      const palette = readMapPalette(mapPanel.viewport);
      mapPanel.status.textContent = name ?? 'All areas';
      mapPanel.fit.disabled = !selectedRowId;
      mapPanel.viewport.replaceChildren(renderSvgView(document, {
        label: name ? `Planning area boundary for ${name}` : 'Singapore planning area boundaries',
        places: [], water: palette.water,
        layers: [
          { polygons: allPolygons, fit: !selectedRowId },
          ...(selectedRowId ? [{ lines: polygons.get(selectedRowId).flat() }] : []),
        ],
      }));
    }

    function tableState() {
      const query = search.value.trim().toLowerCase();
      const visible = rows.filter(row => row.cells.some(value => value.toLowerCase().includes(query)));
      status.textContent = `${visible.length} of ${rows.length} areas`;
      return {
        columns, rows: visible,
        selectedRowId: visible.some(row => row.id === selectedRowId) ? selectedRowId : undefined,
        onActivateRow(id) {
          selectedRowId = id;
          grid.update(tableState());
          renderMap();
        },
      };
    }

    const grid = mountDataView(table, tableState());
    search.addEventListener('input', () => grid.update(tableState()));
    resetMap = () => {
      selectedRowId = undefined;
      grid.update(tableState());
      renderMap();
    };
    renderMap();

    function credit(text, url) {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.textContent = text;
      return anchor;
    }
    source.append(attribution + ' ', credit('Source dataset', sourceUrl), ' · ', credit(license, licenseUrl));
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        const notice = document.createElement('p');
        notice.textContent = 'Offline caching is unavailable in this browser.';
        source.after(notice);
      });
    }
    areas.removeEventListener('toggle', start);
  } catch (error) {
    loading = false;
    status.textContent = error.message;
    mapPanel.status.textContent = 'Planning area map is unavailable.';
  }
}

areas.addEventListener('toggle', start);
void start();
