export function getTypeLabel(type) {
  const labels = {
    science: 'Научные исследования',
    overland: 'Сухопутный переход',
    transantarctic: 'Трансантарктический поход',
    'research-voyage': 'Научный морской рейс',
  };
  return labels[type] || type;
}

export function renderAllRoutesSummary(panel, routes) {
  const summary = document.createDocumentFragment();
  const title = document.createElement('h3');
  title.className = 'detail-title';
  title.textContent = 'Сравнение маршрутов';

  const description = document.createElement('p');
  description.className = 'detail-description';
  description.textContent =
    `На карте показаны все найденные экспедиции (${routes.length}). ` +
    'Линии обозначают общую последовательность пунктов пути.';
  summary.append(title, description);

  routes.forEach(({properties}) => {
    const item = document.createElement('p');
    item.className = 'comparison-item';
    const {name, period, expeditionType} = properties;
    item.textContent = `${name} · ${period} · ${getTypeLabel(expeditionType)}`;
    summary.append(item);
  });

  panel.replaceChildren(summary);
}

export function renderExpeditionDetails(panel, expedition) {
  const content = document.createDocumentFragment();
  const title = document.createElement('h3');
  title.className = 'detail-title';
  title.textContent = expedition.name;

  const metadata = document.createElement('p');
  metadata.className = 'detail-meta';
  const {period, region, expeditionType} = expedition;
  metadata.textContent =
    `${period} · ${region} · ${getTypeLabel(expeditionType)}`;

  const description = document.createElement('p');
  description.className = 'detail-description';
  description.textContent = expedition.description;
  content.append(title, metadata, description);

  if (expedition.routeNote) {
    const note = document.createElement('p');
    note.className = 'route-note';
    const accuracy = getAccuracyLabel(expedition.routeAccuracy);
    note.textContent =
        `Точность маршрута: ${accuracy}. ${expedition.routeNote}`;
    content.append(note);
  }

  const images = Object.entries(expedition.images || {});
  images.forEach(([kind, imageData]) => {
    const heading = document.createElement('h4');
    heading.className = 'section-title';
    heading.textContent =
      kind === 'ship' ? 'Судно экспедиции' : 'Место экспедиции';
    content.append(heading, createFigure(imageData));
  });

  const participants = expedition.participants || [];
  if (participants.length > 0) {
    const peopleHeading = document.createElement('h4');
    peopleHeading.className = 'section-title';
    peopleHeading.textContent = 'Участники';
    const peopleList = document.createElement('div');
    peopleList.className = 'participant-list';
    const biography = document.createElement('section');
    biography.className = 'participant-biography';
    biography.id = 'participant-biography';
    biography.setAttribute('aria-live', 'polite');
    biography.hidden = true;

    participants.forEach((person) => {
      peopleList.append(createParticipantButton(person, peopleList, biography));
    });
    content.append(peopleHeading, peopleList, biography);
  }

  const sources = expedition.sources;
  if (sources.length > 0) {
    const sourceHeading = document.createElement('h4');
    sourceHeading.className = 'section-title';
    sourceHeading.textContent = 'Источники';
    const sourceList = document.createElement('ul');
    sourceList.className = 'source-list';
    sources.forEach((source) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = source.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = source.label;
      item.append(link);
      sourceList.append(item);
    });
    content.append(sourceHeading, sourceList);
  }

  panel.replaceChildren(content);
}

function getAccuracyLabel(accuracy) {
  return (
    {
      verified: 'проверенный',
      approximate: 'приблизительный',
      schematic: 'схематический',
    }[accuracy] || 'не указана'
  );
}

function createParticipantButton(person, peopleList, biography) {
  const button = document.createElement('button');
  button.className = 'participant-option';
  button.type = 'button';
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', biography.id);

  const portrait = document.createElement('img');
  portrait.src = person.image;
  portrait.alt = person.imageAlt;
  portrait.width = 44;
  portrait.height = 50;
  portrait.loading = 'lazy';
  portrait.decoding = 'async';

  const identity = document.createElement('span');
  identity.className = 'participant-identity';
  const name = document.createElement('strong');
  name.textContent = person.name;
  const role = document.createElement('span');
  role.textContent = person.role;
  identity.append(name, role);
  button.append(portrait, identity);

  button.addEventListener('click', () => {
    const isOpen = button.getAttribute('aria-expanded') === 'true';
    peopleList.querySelectorAll('.participant-option').forEach((option) => {
      option.setAttribute('aria-expanded', 'false');
    });
    biography.replaceChildren();
    biography.hidden = isOpen;
    if (isOpen) {
      return;
    }

    button.setAttribute('aria-expanded', 'true');
    const biographyTitle = document.createElement('h5');
    biographyTitle.textContent = person.name;
    const biographyText = document.createElement('p');
    biographyText.textContent = person.biography;
    const more = document.createElement('a');
    more.href = person.wikipedia;
    more.target = '_blank';
    more.rel = 'noopener noreferrer';
    more.textContent = 'Подробнее в русской Википедии';
    const photoCredit = document.createElement('span');
    photoCredit.className = 'image-credit';
    photoCredit.textContent =
      'Фото: Wikimedia Commons · общественное достояние';
    biography.append(biographyTitle, biographyText, more, photoCredit);
    biography.hidden = false;
  });

  return button;
}

function createFigure(imageData) {
  const figure = document.createElement('figure');
  figure.className = 'expedition-figure';
  const image = document.createElement('img');
  image.src = imageData.src;
  image.alt = imageData.alt;
  image.width = imageData.width;
  image.height = imageData.height;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.addEventListener(
    'error',
    () => figure.classList.add('image-unavailable'),
    {once: true},
  );

  const caption = document.createElement('figcaption');
  const description = document.createElement('span');
  description.textContent = imageData.caption;
  const credit = document.createElement('span');
  credit.textContent = `${imageData.credit} · Лицензия: ${imageData.license}`;
  const article = document.createElement('a');
  article.href = imageData.wikipedia;
  article.target = '_blank';
  article.rel = 'noopener noreferrer';
  article.textContent = 'Дополнительная информация';
  caption.append(description, credit, article);
  figure.append(image, caption);
  return figure;
}
