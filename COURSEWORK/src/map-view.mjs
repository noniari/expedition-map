export function createMapView(leaflet) {
  const map = leaflet.map('map', {
    center: [-72, 165],
    zoom: 2,
    minZoom: 1,
    maxZoom: 9,
    zoomSnap: 0.25,
    wheelPxPerZoomLevel: 120,
    scrollWheelZoom: true,
    maxBounds: [
      [-85.051129, -180],
      [85.051129, 180],
    ],
    maxBoundsViscosity: 1,
    worldCopyJump: false,
    bounceAtZoomLimits: false,
  });

  const baseLayer = leaflet
    .tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', {
      subdomains: 'abc',
      maxZoom: 9,
      noWrap: true,
      updateWhenIdle: true,
      updateWhenZooming: false,
      keepBuffer: 24,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://www.openstreetmap.fr/">OpenStreetMap France</a>',
    })
    .addTo(map);

  let coordinateReadout;
  let expeditionLayer;

  const coordinateControl = leaflet.control({position: 'bottomleft'});
  coordinateControl.onAdd = () => {
    coordinateReadout = leaflet.DomUtil.create('div', 'coordinate-readout');
    coordinateReadout.setAttribute(
      'aria-label',
      'Координаты выбранной точки: широта, долгота',
    );
    coordinateReadout.setAttribute('aria-live', 'polite');
    coordinateReadout.textContent = 'Координаты: —';
    return coordinateReadout;
  };
  coordinateControl.addTo(map);

  leaflet.control.scale({imperial: false}).addTo(map);
  map.on('click', ({latlng}) => {
    coordinateReadout.textContent =
        `Ш: ${latlng.lat.toFixed(4)}° · Д: ${latlng.lng.toFixed(4)}°`;
  });

  const legendControl = leaflet.control({position: 'bottomright'});
  legendControl.onAdd = () => {
    const legend = leaflet.DomUtil.create('div', 'map-legend');
    const title = document.createElement('strong');
    title.textContent = 'Условные обозначения';
    legend.append(title);

    const rows = [
      {className: 'route', label: 'Маршрут (цвет = экспедиция)'},
      {className: 'base', symbol: 'Б', label: 'База или зимовка'},
      {className: 'observation', symbol: 'О', label: 'Место наблюдения'},
      {className: 'finish', symbol: 'Ф', label: 'Финиш / предел похода'},
    ];
    rows.forEach(({className, symbol = '', label}) => {
      const row = document.createElement('div');
      row.className = 'legend-row';
      const marker = document.createElement('span');
      marker.className = `legend-marker ${className}`;
      marker.textContent = symbol;
      const text = document.createElement('span');
      text.textContent = label;
      row.append(marker, text);
      legend.append(row);
    });

    leaflet.DomEvent.disableClickPropagation(legend);
    return legend;
  };
  legendControl.addTo(map);

  return {
    show(features) {
      expeditionLayer?.remove();
      expeditionLayer = leaflet
        .geoJSON(
          {type: 'FeatureCollection', features},
          {
            style: (feature) => ({
              color: feature.properties.color || 'brown',
              weight: feature.properties.kind === 'route' ? 4 : 2,
              opacity: 0.9,
            }),
            pointToLayer: (feature, latlng) => {
              const markerType = feature.properties.markerType || 'observation';
              const markerStyles = {base: 'Б', finish: 'Ф', observation: 'О'};
              const markerSymbol =
                markerStyles[markerType] || markerStyles.observation;
              const icon = leaflet.divIcon({
                className: markerType === 'finish' ?
                  'map-marker-icon finish-marker' :
                  'map-marker-icon base-marker',
                html: markerSymbol,
                iconSize: [28, 28],
                iconAnchor: [14, 14],
                popupAnchor: [0, -14],
              });
              return leaflet.marker(latlng, {icon});
            },
            onEachFeature: (feature, layer) => {
              const popup = document.createElement('div');
              const title = document.createElement('strong');
              title.textContent =
                feature.properties.title || feature.properties.name;
              popup.append(title);

              if (feature.properties.date) {
                const date = document.createElement('p');
                date.textContent = feature.properties.date;
                popup.append(date);
              }

              if (feature.properties.description) {
                const description = document.createElement('p');
                description.textContent = feature.properties.description;
                popup.append(description);
              }

              layer.bindPopup(popup);
            },
          },
        )
        .addTo(map);

      const bounds = expeditionLayer.getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, {
          padding: [32, 32],
          maxZoom: 6,
          animate: false,
        });
      }
      if (!map.hasLayer(baseLayer)) {
        baseLayer.addTo(map);
      }
    },
    clear() {
      expeditionLayer?.remove();
      expeditionLayer = undefined;
    },
  };
}
