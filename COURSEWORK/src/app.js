import {loadCollection} from './data.mjs';
import {createExpeditionSearch} from './search.mjs';
import {
  getTypeLabel,
  renderAllRoutesSummary,
  renderExpeditionDetails,
} from './details.mjs';
import {
  getRouteFeatures,
  validateExpeditionCollection,
} from './validation.mjs';
import {createMapView} from './map-view.mjs';

const elements = {
  expeditionList: document.querySelector('#expedition-list'),
  expeditionDetails: document.querySelector('#expedition-details'),
  expeditionSearch: document.querySelector('#expedition-search'),
  expeditionRegion: document.querySelector('#expedition-region'),
  expeditionType: document.querySelector('#expedition-type'),
  startYear: document.querySelector('#start-year'),
  endYear: document.querySelector('#end-year'),
  reset: document.querySelector('#expedition-reset'),
  showAll: document.querySelector('#show-all-expeditions'),
  resultsCount: document.querySelector('#results-count'),
};

function setControlsDisabled(disabled) {
  const controls = [
    elements.expeditionSearch,
    elements.expeditionRegion,
    elements.expeditionType,
    elements.startYear,
    elements.endYear,
    elements.reset,
    elements.showAll,
  ];
  for (const control of controls) {
    control.disabled = disabled;
  }
}

setControlsDisabled(true);

const mapView = createMapView(L);
let expeditionCollection;
let routeFeatures = [];
let observationFeatures = [];
let searchExpeditions = createExpeditionSearch([]);
let allRoutesMode = false;
let selectedExpeditionId;

if (
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1')
) {
  navigator.serviceWorker
    .register('./sw.js', {scope: './'})
    .catch((error) => {
      console.error('Не удалось включить кэш тайлов:', error);
    });
}

elements.expeditionSearch.addEventListener('input', renderExpeditionList);
elements.expeditionRegion.addEventListener('change', renderExpeditionList);
elements.expeditionType.addEventListener('change', renderExpeditionList);
elements.startYear.addEventListener('input', renderExpeditionList);
elements.endYear.addEventListener('input', renderExpeditionList);
elements.reset.addEventListener('click', resetFilters);
elements.showAll.addEventListener('click', () => {
  allRoutesMode = !allRoutesMode;
  renderExpeditionList();
});

loadCollection()
  .then((collection) => {
    const validationErrors = validateExpeditionCollection(collection);
    if (validationErrors.length > 0) {
      throw new Error(`Ошибка проверки данных: ${validationErrors.join(' ')}`);
    }

    expeditionCollection = collection;
    routeFeatures = getRouteFeatures(collection);
    observationFeatures = collection.features.filter(
      (feature) => feature.properties?.kind === 'observation',
    );
    searchExpeditions = createExpeditionSearch(
      routeFeatures,
      observationFeatures,
    );
    populateFilterOptions(routeFeatures);
    setControlsDisabled(false);
    renderExpeditionList();
  })
  .catch((error) => {
    setControlsDisabled(true);
    console.error(error);
    elements.resultsCount.textContent =
      'Данные не загрузились или не прошли проверку.';
    elements.expeditionList.textContent =
      'Не удалось показать экспедиции. Проверьте соединение и GeoJSON.';
  });

function populateFilterOptions(routes) {
  const regions = [
    ...new Set(routes.map(({properties}) => properties.region)),
  ].sort();
  const types = [
    ...new Set(routes.map(({properties}) => properties.expeditionType)),
  ].sort();

  regions.forEach((region) => {
    elements.expeditionRegion.add(new Option(region, region));
  });

  types.forEach((type) => {
    elements.expeditionType.add(new Option(getTypeLabel(type), type));
  });
}

function getFilters() {
  return {
    query: elements.expeditionSearch.value,
    region: elements.expeditionRegion.value,
    type: elements.expeditionType.value,
    startYear: Number(elements.startYear.value),
    endYear: Number(elements.endYear.value),
  };
}

function resetFilters() {
  selectedExpeditionId = undefined;
  elements.expeditionSearch.value = '';
  elements.expeditionRegion.value = 'all';
  elements.expeditionType.value = 'all';
  elements.startYear.value = '1897';
  elements.endYear.value = '2026';
  allRoutesMode = false;
  renderExpeditionList();
}

function renderExpeditionList() {
  const filters = getFilters();
  const validYears =
    Number.isInteger(filters.startYear) &&
    Number.isInteger(filters.endYear) &&
    filters.startYear >= 1897 &&
    filters.endYear <= 2026 &&
    filters.startYear <= filters.endYear;

  elements.expeditionList.replaceChildren();
  if (!validYears) {
    elements.resultsCount.textContent =
      'Укажите целые годы от 1897 до 2026. ' +
      'Начальный год не должен быть больше конечного.';
    elements.expeditionList.textContent =
      'Исправьте диапазон дат, чтобы увидеть результаты.';
    elements.showAll.disabled = true;
    elements.showAll.setAttribute('aria-pressed', 'false');
    elements.showAll.textContent = 'Показать все найденные на карте';
    allRoutesMode = false;
    mapView.clear();
    elements.expeditionDetails.replaceChildren();
    return;
  }

  const filteredRoutes = searchExpeditions(filters);
  elements.resultsCount.textContent =
    `Найдено экспедиций: ${filteredRoutes.length}`;
  elements.showAll.disabled = filteredRoutes.length === 0;
  elements.showAll.setAttribute('aria-pressed', String(allRoutesMode));
  elements.showAll.textContent = allRoutesMode
    ? 'Показать одну экспедицию'
    : 'Показать все найденные на карте';

  if (filteredRoutes.length === 0) {
    elements.expeditionList.textContent =
      'По заданным условиям экспедиции не найдены.';
    elements.expeditionDetails.replaceChildren();
    selectedExpeditionId = undefined;
    allRoutesMode = false;
    elements.showAll.setAttribute('aria-pressed', 'false');
    elements.showAll.textContent = 'Показать все найденные на карте';
    mapView.clear();
    return;
  }

  filteredRoutes.forEach((route) => {
    const {expeditionId, name, region, period, expeditionType} =
      route.properties;
    const button = document.createElement('button');
    button.className = 'expedition-option';
    button.type = 'button';
    button.style.setProperty('--route-color', route.properties.color);
    button.setAttribute(
      'aria-pressed',
      String(!allRoutesMode && expeditionId === selectedExpeditionId),
    );

    const title = document.createElement('span');
    title.className = 'expedition-option-title';
    title.textContent = name;

    const metadata = document.createElement('span');
    metadata.className = 'expedition-option-meta';
    metadata.textContent =
      `${period} · ${region} · ${getTypeLabel(expeditionType)}`;

    button.append(title, metadata);
    button.addEventListener('click', () => selectExpedition(expeditionId));
    elements.expeditionList.append(button);
  });

  if (allRoutesMode) {
    showRoutes(filteredRoutes);
    renderAllRoutesSummary(elements.expeditionDetails, filteredRoutes);
    return;
  }

  const selectedRoute = filteredRoutes.find(
    (route) => route.properties.expeditionId === selectedExpeditionId,
  );
  const routeToShow = selectedRoute || filteredRoutes[0];
  selectedExpeditionId = routeToShow.properties.expeditionId;
  elements.expeditionList
    .querySelectorAll('.expedition-option')
    .forEach((button, index) => {
      button.setAttribute(
        'aria-pressed',
        String(filteredRoutes[index] === routeToShow),
      );
    });
  mapView.show(getFeaturesForRoutes([routeToShow]));
  renderExpeditionDetails(elements.expeditionDetails, routeToShow.properties);
}

function selectExpedition(expeditionId) {
  const route = routeFeatures.find(
    ({properties}) => properties.expeditionId === expeditionId,
  );
  if (!route) {
    return;
  }

  selectedExpeditionId = expeditionId;
  allRoutesMode = false;
  renderExpeditionList();
}

function showRoutes(routes) {
  const features = getFeaturesForRoutes(routes);
  mapView.show(features);
  selectedExpeditionId = undefined;
  elements.expeditionList
    .querySelectorAll('.expedition-option')
    .forEach((button) => {
      button.setAttribute('aria-pressed', 'false');
    });
}

function getFeaturesForRoutes(routes) {
  const routeIds = new Set(
    routes.map(({properties}) => properties.expeditionId),
  );
  return expeditionCollection.features.filter((feature) =>
    routeIds.has(feature.properties.expeditionId),
  );
}
