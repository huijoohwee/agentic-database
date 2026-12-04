const areas = document.querySelector('#areas');
const search = document.querySelector('#search');
const table = document.querySelector('#table');
const status = document.querySelector('#status');
const selection = document.querySelector('#selection');
const map = document.querySelector('#map');
const reset = document.querySelector('#reset');
const source = document.querySelector('#source');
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
      selection.textContent = name ?? 'All areas';
      reset.disabled = !selectedRowId;
      map.replaceChildren(renderSvgView(document, {
        label: name ? `Planning area boundary for ${name}` : 'Singapore planning area boundaries',
        places: [], water: '#ecf7fa',
        layers: [
          { polygons: allPolygons, fit: !selectedRowId, fill: '#e4eeea', stroke: '#587970', strokeWidth: .7 },
          ...(selectedRowId ? [{ polygons: polygons.get(selectedRowId), fill: '#8ed9c3', stroke: '#07574f', strokeWidth: 2 }] : []),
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
    reset.addEventListener('click', () => {
      selectedRowId = undefined;
      grid.update(tableState());
      renderMap();
    });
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
  }
}

areas.addEventListener('toggle', start);
void start();
