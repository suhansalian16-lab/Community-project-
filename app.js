// Form submission
var form = document.getElementById('eligibility-form');
var resultsSection = document.getElementById('results-section');
var resultsList = document.getElementById('results-list');
var resultsSummary = document.getElementById('results-summary');
var noResults = document.getElementById('no-results');
var matchedSchemes = [];
var schemes = [];
var schemesLoaded = false;
var dataStatus = document.getElementById('data-status');
var networkStatus = document.getElementById('network-status');
var languageStatus = document.getElementById('language-status');
var submitButton = form.querySelector('button[type="submit"]');
var languageButtons = document.querySelectorAll('.language-btn');
var currentLanguage = 'en';
var currentDataStatus = 'loading';
var kannadaTranslations = null;
var languageLoading = false;
var requestedLanguage = 'en';
var openSchemeId = null;
var selectedState = '';
var officialListings = null;
var officialListingsPromise = null;
var officialListingsLoading = false;
var officialListingsError = false;
var cachedResponseSeen = false;
var cacheUpdateFailed = false;
var cacheUnavailable = false;
var lastFocusedElement = null;
var staleAfterDays = 14;
var formError = document.getElementById('form-error');

function isStale(checkedAt) {
  if (!checkedAt) return true;
  var checkedDate = new Date(checkedAt);
  if (isNaN(checkedDate.getTime())) return true;
  return Date.now() - checkedDate.getTime() > staleAfterDays * 24 * 60 * 60 * 1000;
}

function updateNetworkStatus() {
  var key;
  var fallback;
  if (!navigator.onLine) {
    key = 'network.offline';
    fallback = 'Offline. Cached information may be unavailable or outdated.';
  } else if (cacheUnavailable) {
    key = 'network.unavailable';
    fallback = 'Offline support could not be initialized. Keep this page open while connected.';
  } else if (cacheUpdateFailed) {
    key = 'network.updateFailed';
    fallback = 'An update could not be cached. The downloaded information remains visible; the offline copy may be old or unavailable.';
  } else if (cachedResponseSeen) {
    key = 'network.cached';
    fallback = 'You are viewing cached information, which may be outdated.';
  } else if (schemesLoaded || officialListings) {
    key = 'network.online';
    fallback = 'Connected. Checked dates are shown with scheme information.';
  } else {
    key = 'network.checking';
    fallback = 'Checking connection and saved information...';
  }
  networkStatus.textContent = uiText(key, fallback);
  networkStatus.className = !navigator.onLine || cachedResponseSeen || cacheUpdateFailed
    || cacheUnavailable
    ? 'network-warning'
    : '';
}

function uiText(key, fallback) {
  if (currentLanguage === 'kn' && kannadaTranslations && kannadaTranslations.ui[key]) {
    return kannadaTranslations.ui[key];
  }
  return fallback;
}

function addTextElement(parent, tagName, className, text) {
  var element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = text;
  parent.appendChild(element);
  return element;
}

function addOfficialLink(parent, url, label) {
  var parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch (error) {
    return;
  }
  if (
    parsedUrl.protocol !== 'https:' ||
    (parsedUrl.hostname !== 'ssp.karnataka.gov.in' &&
      parsedUrl.hostname !== 'scholarships.gov.in')
  ) return;

  var link = addTextElement(parent, 'a', '', label);
  link.href = parsedUrl.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
}

function loadOfficialListings() {
  if (officialListings) return Promise.resolve(officialListings);
  if (officialListingsPromise) return officialListingsPromise;

  var container = document.getElementById('official-listings');
  container.textContent = uiText('listings.loading', 'Loading current official listings...');
  officialListingsLoading = true;
  officialListingsError = false;
  officialListingsPromise = fetch('data/official-listings.json')
    .then(function(response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      cachedResponseSeen = cachedResponseSeen || response.headers.get('X-Offline-Cache') === 'true';
      return response.json();
    })
    .then(function(data) {
      if (
        !data.karnataka ||
        !Array.isArray(data.karnataka.schemes) ||
        !Array.isArray(data.karnataka.departmentDeadlines) ||
        !data.national ||
        !Array.isArray(data.national.schemes)
      ) throw new Error('Invalid official listing data');
      officialListings = data;
      officialListingsLoading = false;
      officialListingsError = false;
      officialListingsPromise = null;
      container.removeAttribute('role');
      updateNetworkStatus();
      renderOfficialListings();
      return data;
    })
    .catch(function(error) {
      officialListingsLoading = false;
      officialListingsError = true;
      officialListingsPromise = null;
      console.error('Could not load official scholarship listings:', error);
      updateNetworkStatus();
      container.textContent = uiText(
        'listings.loadError',
        'The latest official listings could not be loaded. Your profile matches above are still available.'
      );
      container.className = 'official-listings-error';
      container.setAttribute('role', 'alert');
      return null;
    });
  return officialListingsPromise;
}

function setDataStatus(key) {
  currentDataStatus = key;
  var messages = {
    loading: ['data.loading', 'Loading scholarship information...'],
    loadError: ['data.loadError', 'Could not load scholarship information. Please refresh and try again.'],
    wait: ['data.wait', 'Scholarship information is still loading. Please wait.'],
    cached: ['data.cached', 'Loaded saved information. It may be outdated.']
  };
  dataStatus.textContent = key ? uiText(messages[key][0], messages[key][1]) : '';
  updateNetworkStatus();
}

function displayLabel(group, value) {
  if (currentLanguage === 'kn' && kannadaTranslations && kannadaTranslations[group]) {
    return kannadaTranslations[group][value] || value;
  }
  var englishLabels = {
    programTypes: {
      scholarship: 'Scholarship',
      'education-loan': 'Education loan',
      apprenticeship: 'Apprenticeship'
    },
    audiences: {
      students: 'Students',
      apprentices: 'Apprentices'
    },
    coverageTypes: {
      national: 'National',
      state: 'State-specific'
    }
  };
  return englishLabels[group] && englishLabels[group][value] ? englishLabels[group][value] : value;
}

function officialSchemeName(scheme) {
  if (currentLanguage !== 'kn') return '';
  return '<p class="official-name"><strong>' + uiText('scheme.officialName', 'Official name:') +
    '</strong> ' + scheme.name + '</p>';
}

function isValidScheme(scheme) {
  return Boolean(
    scheme &&
    typeof scheme.id === 'number' &&
    scheme.name &&
    scheme.description &&
    scheme.benefit &&
    scheme.link &&
    typeof scheme.programType === 'string' &&
    Array.isArray(scheme.audience) &&
    scheme.audience.length &&
    scheme.coverage &&
    (scheme.coverage.type === 'national' || scheme.coverage.type === 'state') &&
    Array.isArray(scheme.coverage.states) &&
    (scheme.coverage.type !== 'state' || scheme.coverage.states.length > 0) &&
    scheme.eligibility &&
    Array.isArray(scheme.eligibility.education) &&
    Array.isArray(scheme.eligibility.categories) &&
    typeof scheme.eligibility.gender === 'string' &&
    Array.isArray(scheme.documents) &&
    Array.isArray(scheme.applicationSteps) &&
    Array.isArray(scheme.incompleteFields)
  );
}

function schemeText(scheme, field) {
  if (currentLanguage === 'kn' && kannadaTranslations && kannadaTranslations.schemes[String(scheme.id)]) {
    var localizedValue = kannadaTranslations.schemes[String(scheme.id)][field];
    if (localizedValue) return localizedValue;
  }
  if (field === 'eligibilityNote') return scheme.eligibility.note || '';
  return scheme[field];
}

function schemeDocuments(scheme) {
  if (currentLanguage === 'kn' && kannadaTranslations && kannadaTranslations.schemes[String(scheme.id)]) {
    return kannadaTranslations.schemes[String(scheme.id)].documents || scheme.documents;
  }
  return scheme.documents;
}

function schemeApplicationSteps(scheme) {
  if (currentLanguage === 'kn' && kannadaTranslations && kannadaTranslations.schemes[String(scheme.id)]) {
    return kannadaTranslations.schemes[String(scheme.id)].applicationSteps || scheme.applicationSteps;
  }
  return scheme.applicationSteps;
}

function missingSchemeTranslations(scheme) {
  if (currentLanguage !== 'kn' || !kannadaTranslations) return [];
  var translatedScheme = kannadaTranslations.schemes[String(scheme.id)] || {};
  var fields = ['name', 'ministry', 'category', 'description', 'availability', 'benefit', 'eligibilityNote', 'documents', 'applicationSteps'];
  return fields.filter(function(field) {
    var sourceValue = field === 'eligibilityNote'
      ? scheme.eligibility.note || ''
      : scheme[field];
    if (Array.isArray(sourceValue)) {
      return sourceValue.length > 0 &&
        (!Array.isArray(translatedScheme[field]) || translatedScheme[field].length !== sourceValue.length);
    }
    return Boolean(sourceValue) && !translatedScheme[field];
  });
}

function translatedFallbackNotice(scheme) {
  var missingFields = missingSchemeTranslations(scheme);
  if (!missingFields.length) return '';
  var labels = {
    name: ['translation.field.name', 'Scheme name'],
    ministry: ['translation.field.ministry', 'Ministry'],
    category: ['translation.field.category', 'Category'],
    description: ['translation.field.description', 'Description'],
    availability: ['translation.field.availability', 'Availability'],
    benefit: ['translation.field.benefit', 'Benefits'],
    eligibilityNote: ['translation.field.eligibilityNote', 'Additional eligibility details'],
    documents: ['translation.field.documents', 'Documents'],
    applicationSteps: ['translation.field.applicationSteps', 'Application steps']
  };
  var displayedFields = missingFields.map(function(field) {
    return uiText(labels[field][0], labels[field][1]);
  }).join(', ');
  return '<p class="match-caution">' +
    uiText(
      'translation.incomplete',
      'Some scheme details are not yet translated to Kannada and are shown in English:'
    ) + ' ' + displayedFields + '</p>';
}

function applyLanguage(language) {
  currentLanguage = language;
  document.documentElement.lang = language === 'kn' ? 'kn' : 'en';
  document.title = uiText('document.title', 'Scholarship & Scheme Eligibility Checker');

  var translatedElements = document.querySelectorAll('[data-i18n]');
  for (var i = 0; i < translatedElements.length; i++) {
    var element = translatedElements[i];
    var key = element.getAttribute('data-i18n');
    var englishText = element.getAttribute('data-english-text');
    if (englishText === null) {
      englishText = element.textContent;
      element.setAttribute('data-english-text', englishText);
    }
    if (element.tagName === 'OPTION' && !element.hasAttribute('value')) {
      element.value = englishText;
    }
    element.textContent = uiText(key, englishText);
  }

  var placeholderElements = document.querySelectorAll('[data-i18n-placeholder]');
  for (var j = 0; j < placeholderElements.length; j++) {
    var input = placeholderElements[j];
    var placeholderKey = input.getAttribute('data-i18n-placeholder');
    var englishPlaceholder = input.getAttribute('data-english-placeholder');
    if (englishPlaceholder === null) {
      englishPlaceholder = input.getAttribute('placeholder');
      input.setAttribute('data-english-placeholder', englishPlaceholder);
    }
    input.setAttribute('placeholder', uiText(placeholderKey, englishPlaceholder));
  }

  var ariaElements = document.querySelectorAll('[data-i18n-aria-label]');
  for (var k = 0; k < ariaElements.length; k++) {
    var ariaElement = ariaElements[k];
    var ariaKey = ariaElement.getAttribute('data-i18n-aria-label');
    var englishAriaLabel = ariaElement.getAttribute('data-english-aria-label');
    if (englishAriaLabel === null) {
      englishAriaLabel = ariaElement.getAttribute('aria-label');
      ariaElement.setAttribute('data-english-aria-label', englishAriaLabel);
    }
    ariaElement.setAttribute('aria-label', uiText(ariaKey, englishAriaLabel));
  }

  for (var buttonIndex = 0; buttonIndex < languageButtons.length; buttonIndex++) {
    var active = languageButtons[buttonIndex].getAttribute('data-language') === language;
    languageButtons[buttonIndex].classList.toggle('active', active);
    languageButtons[buttonIndex].setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  languageStatus.textContent = '';
  setDataStatus(currentDataStatus);
  updateNetworkStatus();
  renderOfficialListings();

  if (resultsSection.style.display !== 'none') {
    var activeFilter = document.querySelector('.filter-btn.active');
    var filter = activeFilter ? activeFilter.getAttribute('data-filter') : 'All';
    var visibleSchemes = matchedSchemes;
    if (filter !== 'All') {
      visibleSchemes = [];
      for (var resultIndex = 0; resultIndex < matchedSchemes.length; resultIndex++) {
        if (matchedSchemes[resultIndex].scheme.category === filter) visibleSchemes.push(matchedSchemes[resultIndex]);
      }
    }
    showResults(visibleSchemes);
  }

  if (openSchemeId !== null) openModal(openSchemeId);
}

function selectLanguage(language) {
  requestedLanguage = language;
  if (language === 'en') {
    applyLanguage('en');
    return;
  }

  if (kannadaTranslations) {
    applyLanguage('kn');
    return;
  }
  if (languageLoading) return;

  languageLoading = true;
  languageStatus.textContent = uiText('language.loading', 'Loading Kannada translations...');
  fetch('locales/kn.json')
    .then(function(response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    })
    .then(function(data) {
      if (!data.ui || !data.schemes) throw new Error('Invalid Kannada translation file');
      kannadaTranslations = data;
      languageLoading = false;
      if (requestedLanguage === 'kn') applyLanguage('kn');
    })
    .catch(function(error) {
      languageLoading = false;
      console.error('Could not load Kannada translations:', error);
      if (requestedLanguage === 'kn') {
        languageStatus.textContent = uiText(
          'language.loadError',
          'Kannada translations could not be loaded. English remains active.'
        );
      }
    });
}

for (var languageIndex = 0; languageIndex < languageButtons.length; languageIndex++) {
  languageButtons[languageIndex].addEventListener('click', function() {
    selectLanguage(this.getAttribute('data-language'));
  });
}

setDataStatus('loading');

fetch('data/schemes.json')
  .then(function(response) {
    if (!response.ok) throw new Error('HTTP ' + response.status);
    cachedResponseSeen = response.headers.get('X-Offline-Cache') === 'true';
    return response.json();
  })
  .then(function(data) {
    if (!Array.isArray(data) || !data.every(isValidScheme)) {
      throw new Error('Scheme data contains an invalid or incomplete record');
    }
    schemes = data;
    schemesLoaded = true;
    submitButton.disabled = false;
    setDataStatus(cachedResponseSeen ? 'cached' : '');
  })
  .catch(function(error) {
    console.error('Could not load scholarship data:', error);
    dataStatus.setAttribute('role', 'alert');
    setDataStatus('loadError');
  });

form.addEventListener('submit', function(e) {
  e.preventDefault();

  if (!schemesLoaded) {
    setDataStatus('wait');
    return;
  }

  formError.hidden = true;
  formError.textContent = '';
  var invalidControls = form.querySelectorAll('[aria-invalid="true"]');
  for (var clearIndex = 0; clearIndex < invalidControls.length; clearIndex++) {
    invalidControls[clearIndex].setAttribute('aria-invalid', 'false');
  }

  var profile = {
    age: parseInt(document.getElementById('age').value),
    gender: document.getElementById('gender').value,
    category: document.getElementById('category').value,
    education: document.getElementById('education').value,
    income: parseInt(document.getElementById('income').value),
    state: document.getElementById('state').value,
    disability: document.getElementById('disability').value === 'Yes'
  };

  selectedState = profile.state;
  matchedSchemes = checkEligibility(profile, schemes);
  showResults(matchedSchemes);

  resultsSection.style.display = 'block';
  loadOfficialListings().then(function() {
    renderOfficialListings();
  });
  resultsSection.scrollIntoView({ behavior: 'smooth' });

  // reset filter
  var pills = document.querySelectorAll('.filter-btn');
  for (var i = 0; i < pills.length; i++) {
    pills[i].classList.remove('active');
  }
  document.querySelector('[data-filter="All"]').classList.add('active');
});

form.addEventListener('reset', function() {
  window.setTimeout(function() {
    matchedSchemes = [];
    selectedState = '';
    resultsSection.style.display = 'none';
    resultsList.textContent = '';
    resultsSummary.textContent = '';
    noResults.style.display = 'none';
    formError.hidden = true;
    formError.textContent = '';
    var ariaInvalidControls = form.querySelectorAll('[aria-invalid="true"]');
    for (var clearIndex = 0; clearIndex < ariaInvalidControls.length; clearIndex++) {
      ariaInvalidControls[clearIndex].setAttribute('aria-invalid', 'false');
    }
    dataStatus.setAttribute('role', 'status');
    dataStatus.textContent = uiText('form.clearStatus', 'Profile cleared. No profile details are stored.');
    if (modalBg) closeModal();
    for (var index = 0; index < filterBtns.length; index++) {
      filterBtns[index].classList.toggle('active', filterBtns[index].getAttribute('data-filter') === 'All');
    }
  }, 0);
});

form.addEventListener('invalid', function(event) {
  var control = event.target;
  if (!control || !control.matches || !control.matches('input, select')) return;
  control.setAttribute('aria-invalid', 'true');
  formError.textContent = uiText(
    'form.error',
    'Please complete the required fields with valid values before checking schemes.'
  );
  formError.hidden = false;
}, true);

form.addEventListener('input', function(event) {
  if (event.target && event.target.setAttribute) {
    event.target.setAttribute('aria-invalid', 'false');
  }
  if (!form.querySelector('[aria-invalid="true"]')) {
    formError.hidden = true;
    formError.textContent = '';
  }
});

form.addEventListener('change', function(event) {
  if (event.target && event.target.setAttribute) {
    event.target.setAttribute('aria-invalid', 'false');
  }
  if (!form.querySelector('[aria-invalid="true"]')) {
    formError.hidden = true;
    formError.textContent = '';
  }
});

// Show results
function showResults(list) {
  resultsSummary.innerHTML = uiText(
    'results.found',
    'Found <span>{count}</span> possible matches based on the checked profile fields'
  ).replace('{count}', list.length);

  resultsList.innerHTML = '';
  noResults.style.display = list.length === 0 ? 'block' : 'none';

  for (var i = 0; i < list.length; i++) {
    var match = list[i];
    var s = match.scheme;
    var matchedCriteria = match.matchedCriteria.map(function(criteria) {
      return uiText('match.criteria.' + criteria, criteria);
    }).join(', ');
    var audience = s.audience.map(function(group) {
      return displayLabel('audiences', group);
    }).join(', ');
    var additionalRequirements = schemeText(s, 'eligibilityNote');
    var translationNotice = translatedFallbackNotice(s);
    var reviewNote = s.verificationStatus === 'needs-review' || !s.verifiedOn ||
      !s.verificationSource || !s.applicationSteps.length
      ? '<p class="match-caution">' + uiText('match.review', 'Some scheme details still need source review.') + '</p>'
      : '';
    var staleNote = s.verifiedOn && isStale(s.verifiedOn)
      ? '<p class="match-caution">' + uiText('match.stale', 'This scheme information may be stale; verify it on the official portal.') + '</p>'
      : '';
    var card = document.createElement('div');
    card.className = 'scheme-card';
    card.innerHTML =
      '<div class="card-top">' +
        '<h3>' + schemeText(s, 'name') + '</h3>' +
        '<span class="badge">' + displayLabel('categories', s.category) + '</span>' +
      '</div>' +
      officialSchemeName(s) +
      '<p class="card-ministry">' + schemeText(s, 'ministry') + '</p>' +
      '<p class="card-scope">' +
        uiText('scheme.audience', 'Intended for:') + ' ' + audience + ' · ' +
        uiText('scheme.programType', 'Program type:') + ' ' + displayLabel('programTypes', s.programType) + ' · ' +
        uiText('scheme.coverage', 'Coverage:') + ' ' + displayLabel('coverageTypes', s.coverage.type) +
      '</p>' +
      '<p class="card-desc">' + schemeText(s, 'description') + '</p>' +
      translationNotice +
      (s.verifiedOn
        ? '<p class="card-ministry">' + uiText('scheme.checkedOn', 'Source checked:') + ' ' + s.verifiedOn + '</p>'
        : '') +
      '<div class="card-benefit">💰 ' + schemeText(s, 'benefit') + '</div><br>' +
      '<p class="match-note"><strong>' + uiText('match.possible', 'Possible match—not an eligibility confirmation.') + '</strong> ' +
        uiText('match.basedOn', 'Based on checked fields:') + ' ' + matchedCriteria + '.</p>' +
      (additionalRequirements
        ? '<p class="match-caution"><strong>' + uiText('match.additional', 'Other conditions not checked automatically:') +
          '</strong> ' + additionalRequirements + '</p>'
        : '') +
      reviewNote +
      staleNote +
      '<button class="details-btn" onclick="openModal(' + s.id + ')">' +
        uiText('card.details', 'View Details') +
      '</button>';
    resultsList.appendChild(card);
  }
}

function renderOfficialListings() {
  var container = document.getElementById('official-listings');
  container.className = '';
  container.textContent = '';
  if (!selectedState) return;
  if (!officialListings) {
    if (officialListingsLoading) {
      container.textContent = uiText('listings.loading', 'Loading current official listings...');
    } else if (officialListingsError) {
      container.className = 'official-listings-error';
      container.textContent = uiText(
        'listings.loadError',
        'The latest official listings could not be loaded. Your profile matches above are still available.'
      );
    }
    return;
  }

  var isKarnataka = selectedState === 'Karnataka';
  var section = document.createElement('section');
  section.className = 'official-listings';
  addTextElement(
    section,
    'h2',
    '',
    uiText(
      isKarnataka ? 'listings.karnatakaTitle' : 'listings.nationalTitle',
      isKarnataka ? 'Official scholarship listings for Karnataka' : 'National scholarship listings'
    )
  );
  addTextElement(
    section,
    'p',
    'official-listings-note',
    uiText(
      'listings.reviewNote',
      'These are official listings, not eligibility matches. Check the linked scheme guidelines for eligibility and benefits before applying.'
    )
  );

  if (officialListings.checkedAt) {
    var checkedAt = new Date(officialListings.checkedAt);
    if (!isNaN(checkedAt.getTime())) {
      addTextElement(
        section,
        'p',
        'official-listings-updated',
        uiText('listings.updated', 'Source pages last checked:') + ' ' +
          checkedAt.toLocaleString(currentLanguage === 'kn' ? 'kn-IN' : 'en-IN')
      );
      if (isStale(officialListings.checkedAt)) {
        addTextElement(
          section,
          'p',
          'official-listings-error',
          uiText('listings.stale', 'These listings are older than 14 days. Confirm current details on the official portals.')
        );
      }
    } else {
      addTextElement(
        section,
        'p',
        'official-listings-error',
        uiText('listings.checkedUnavailable', 'The source check date is unavailable.')
      );
    }
  } else {
    addTextElement(
      section,
      'p',
      'official-listings-error',
      uiText('listings.checkedUnavailable', 'The source check date is unavailable.')
    );
  }
  if (cachedResponseSeen) {
    addTextElement(
      section,
      'p',
      'official-listings-error',
      uiText('network.cached', 'You are viewing cached information, which may be outdated.')
    );
  }

  if (isKarnataka) {
    renderKarnatakaListings(section, officialListings.karnataka);
  }
  renderNationalListings(section, officialListings.national);

  container.appendChild(section);
}

function renderListingGroup(parent, titleKey, fallbackTitle, schemes) {
  var details = document.createElement('details');
  details.className = 'listing-group';
  var summary = document.createElement('summary');
  summary.textContent = uiText(titleKey, fallbackTitle) + ' (' + schemes.length + ')';
  details.appendChild(summary);
  var list = document.createElement('div');
  list.className = 'listing-cards';

  for (var i = 0; i < schemes.length; i++) {
    var scheme = schemes[i];
    var card = document.createElement('article');
    card.className = 'listing-card';
    addTextElement(card, 'h3', '', scheme.name || uiText('listings.unnamed', 'Unnamed scheme'));
    var metadata = [scheme.department, scheme.level].filter(Boolean).join(' · ');
    if (metadata) addTextElement(card, 'p', 'listing-meta', metadata);
    list.appendChild(card);
  }

  details.appendChild(list);
  parent.appendChild(details);
}

function renderKarnatakaListings(parent, data) {
  var sourceBlock = document.createElement('div');
  sourceBlock.className = 'listing-source';
  addOfficialLink(
    sourceBlock,
    'https://ssp.karnataka.gov.in/',
    uiText('listings.karnatakaSource', 'Karnataka State Scholarship Portal source')
  );
  parent.appendChild(sourceBlock);

  var schemes = data.schemes || [];
  var preMatric = schemes.filter(function(scheme) { return scheme.level === 'pre-matric'; });
  var postMatric = schemes.filter(function(scheme) { return scheme.level === 'post-matric'; });
  var other = schemes.filter(function(scheme) {
    return scheme.level !== 'pre-matric' && scheme.level !== 'post-matric';
  });
  renderListingGroup(parent, 'listings.preMatric', 'Pre-matric', preMatric);
  renderListingGroup(parent, 'listings.postMatric', 'Post-matric', postMatric);
  if (other.length) renderListingGroup(parent, 'listings.other', 'Other Karnataka listings', other);

  var deadlines = data.departmentDeadlines || [];
  if (deadlines.length) {
    var deadlineDetails = document.createElement('details');
    deadlineDetails.className = 'listing-group';
    var deadlineSummary = document.createElement('summary');
    deadlineSummary.textContent =
      uiText('listings.departmentDeadlines', 'Department deadlines (not scheme-specific)') +
      ' (' + deadlines.length + ')';
    deadlineDetails.appendChild(deadlineSummary);
    var deadlineList = document.createElement('ul');
    deadlineList.className = 'department-deadlines';

    for (var i = 0; i < deadlines.length; i++) {
      var deadline = deadlines[i];
      var deadlineText = [deadline.department, deadline.level, deadline.applicationEnd]
        .filter(Boolean)
        .join(' · ');
      addTextElement(deadlineList, 'li', '', deadlineText);
    }

    deadlineDetails.appendChild(deadlineList);
    parent.appendChild(deadlineDetails);
  }
}

function renderNationalListings(parent, data) {
  var national = data.schemes || [];
  var nationalDetails = document.createElement('details');
  nationalDetails.className = 'listing-group';
  var summary = document.createElement('summary');
  summary.textContent =
    uiText('listings.nationalGroup', 'National Scholarship Portal listings') +
    ' (' + national.length + ')';
  nationalDetails.appendChild(summary);

  var sourceBlock = document.createElement('div');
  sourceBlock.className = 'listing-source';
  addOfficialLink(
    sourceBlock,
    'https://scholarships.gov.in/All-Scholarships',
    uiText('listings.nationalSource', 'National Scholarship Portal source')
  );
  nationalDetails.appendChild(sourceBlock);

  var list = document.createElement('div');
  list.className = 'listing-cards';
  for (var i = 0; i < national.length; i++) {
    var scheme = national[i];
    var card = document.createElement('article');
    card.className = 'listing-card';
    addTextElement(card, 'h3', '', scheme.name || uiText('listings.unnamed', 'Unnamed scheme'));

    if (scheme.applicationEnd) {
      addTextElement(
        card,
        'p',
        'listing-meta',
        uiText('listings.applicationEnd', 'Application closing date:') + ' ' +
          formatListingDate(scheme.applicationEnd)
      );
    } else {
      addTextElement(
        card,
        'p',
        'listing-meta',
        uiText('listings.dateUnavailable', 'No application closing date listed')
      );
    }
    if (scheme.applicationStatusText) {
      addTextElement(card, 'p', 'listing-status', scheme.applicationStatusText);
    }

    var links = document.createElement('p');
    links.className = 'listing-links';
    if (scheme.specificationsUrl) {
      addOfficialLink(links, scheme.specificationsUrl, uiText('listings.guidelines', 'Scheme guidelines'));
    }
    if (scheme.faqUrl) {
      if (links.childNodes.length) links.appendChild(document.createTextNode(' · '));
      addOfficialLink(links, scheme.faqUrl, uiText('listings.faq', 'FAQ'));
    }
    if (links.childNodes.length) card.appendChild(links);
    list.appendChild(card);
  }

  nationalDetails.appendChild(list);
  parent.appendChild(nationalDetails);
}

function formatListingDate(value) {
  var date = new Date(value + 'T00:00:00');
  return isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(currentLanguage === 'kn' ? 'kn-IN' : 'en-IN');
}

// Filters
var filterBtns = document.querySelectorAll('.filter-btn');
for (var i = 0; i < filterBtns.length; i++) {
  filterBtns[i].addEventListener('click', function() {
    for (var j = 0; j < filterBtns.length; j++) {
      filterBtns[j].classList.remove('active');
    }
    this.classList.add('active');

    var f = this.getAttribute('data-filter');
    if (f === 'All') {
      showResults(matchedSchemes);
    } else {
      var filtered = [];
      for (var k = 0; k < matchedSchemes.length; k++) {
        if (matchedSchemes[k].scheme.category === f) filtered.push(matchedSchemes[k]);
      }
      showResults(filtered);
    }
  });
}

// Modal
var modalBg = document.getElementById('modal-bg');
var modalBody = document.getElementById('modal-body');
var modalCloseBtn = document.getElementById('modal-close');

function openModal(id) {
  var scheme = null;
  for (var i = 0; i < schemes.length; i++) {
    if (schemes[i].id === id) { scheme = schemes[i]; break; }
  }
  if (!scheme) return;

  if (modalBg.style.display === 'none') lastFocusedElement = document.activeElement;
  openSchemeId = id;
  var documents = schemeDocuments(scheme);
  var applicationSteps = schemeApplicationSteps(scheme);
  var docsHtml = '';
  for (var i = 0; i < documents.length; i++) {
    docsHtml += '<li>• ' + documents[i] + '</li>';
  }
  var applicationStepsHtml = '';
  if (applicationSteps.length) {
    applicationStepsHtml = '<ol>' + applicationSteps.map(function(step) {
      return '<li>' + step + '</li>';
    }).join('') + '</ol>';
  } else {
    applicationStepsHtml = '<p>' +
      uiText('modal.stepsUnavailable', 'Step-by-step application guidance has not been verified for this listing. Follow the official scheme links below.') +
      '</p>';
  }
  var audienceText = scheme.audience.map(function(group) {
    return displayLabel('audiences', group);
  }).join(', ');
  var coverageText = displayLabel('coverageTypes', scheme.coverage.type);
  if (scheme.coverage.states.length) {
    coverageText += ' (' + scheme.coverage.states.join(', ') + ')';
  }

  var ageEligibility = scheme.eligibility.minAge === null && scheme.eligibility.maxAge === null
    ? uiText('modal.noAge', 'No age limit used in this quick check; see scheme conditions')
    : scheme.eligibility.minAge + ' – ' + scheme.eligibility.maxAge + ' ' +
      uiText('modal.years', 'years');
  var incomeEligibility = scheme.eligibility.maxIncome === null
    ? uiText('modal.noIncome', 'Not used as a general filter; see scheme conditions')
    : '₹' + scheme.eligibility.maxIncome.toLocaleString('en-IN') +
      uiText('modal.perYear', '/year');
  var eligibilityNote = schemeText(scheme, 'eligibilityNote');
  var eligibilityNoteHtml = eligibilityNote
    ? '<li>' + uiText('modal.important', 'Important') + ': ' + eligibilityNote + '</li>'
    : '';
  var availability = schemeText(scheme, 'availability');
  var availabilityHtml = availability
    ? '<p class="card-ministry"><strong>' + uiText('modal.availability', 'Availability') + ':</strong> ' + availability +
      (scheme.verifiedOn ? ' ' + uiText('modal.checkedOn', 'Checked on') + ' ' + scheme.verifiedOn + '.' : '') + '</p>'
    : '';
  var reviewNoticeHtml = scheme.verificationStatus === 'needs-review' || !scheme.verifiedOn || !scheme.verificationSource
    || !scheme.applicationSteps.length
    ? '<p class="match-caution">' +
      uiText('modal.reviewNotice', 'Some details have not been source-verified in this tracker. Confirm current conditions on the official portal.') +
      '</p>'
    : '';
  var incompleteFieldsHtml = '';
  if (scheme.incompleteFields.length) {
    var incompleteFieldLabels = {
      applicationSteps: 'Verified step-by-step application instructions',
      eligibility: 'Complete eligibility conditions',
      verifiedOn: 'Source checked date',
      verificationSource: 'Specific checked source'
    };
    incompleteFieldsHtml = '<p class="match-caution"><strong>' +
      uiText('modal.incompleteFields', 'Unavailable or incomplete in this listing:') +
      '</strong> ' + scheme.incompleteFields.map(function(field) {
        return uiText('modal.incomplete.' + field, incompleteFieldLabels[field] || field);
      }).join(', ') + '</p>';
  }
  var staleNoticeHtml = scheme.verifiedOn && isStale(scheme.verifiedOn)
    ? '<p class="match-caution">' +
      uiText('match.stale', 'This scheme information may be stale; verify it on the official portal.') +
      '</p>'
    : '';
  var translationNoticeHtml = translatedFallbackNotice(scheme);
  var verificationSourceHtml = scheme.verificationSource
    ? '<p><a href="' + scheme.verificationSource + '" target="_blank" rel="noopener noreferrer">' +
      uiText('modal.source', 'View checked official source') + '</a></p>'
    : '';

  modalBody.innerHTML =
    '<h2 id="modal-title">' + schemeText(scheme, 'name') + '</h2>' +
    officialSchemeName(scheme) +
    '<p class="card-ministry">' + schemeText(scheme, 'ministry') + '</p>' +
    '<span class="badge">' + displayLabel('categories', scheme.category) + '</span>' +
    '<p class="card-scope">' +
      uiText('scheme.audience', 'Intended for:') + ' ' + audienceText + ' · ' +
      uiText('scheme.programType', 'Program type:') + ' ' + displayLabel('programTypes', scheme.programType) + ' · ' +
      uiText('scheme.coverage', 'Coverage:') + ' ' + coverageText +
    '</p>' +
    '<p class="desc" style="margin-top:12px">' + schemeText(scheme, 'description') + '</p>' +
    availabilityHtml +
    reviewNoticeHtml +
    incompleteFieldsHtml +
    translationNoticeHtml +
    staleNoticeHtml +
    '<div class="card-benefit">💰 ' + schemeText(scheme, 'benefit') + '</div>' +
    '<h3>📋 ' + uiText('modal.eligibility', 'Eligibility') + '</h3>' +
    '<ul>' +
      '<li>' + uiText('modal.age', 'Age') + ': ' + ageEligibility + '</li>' +
      '<li>' + uiText('modal.income', 'Max Income') + ': ' + incomeEligibility + '</li>' +
      eligibilityNoteHtml +
      '<li>' + uiText('modal.gender', 'Gender') + ': ' + displayLabel('genders', scheme.eligibility.gender) + '</li>' +
      '<li>' + uiText('modal.categories', 'Categories') + ': ' +
        scheme.eligibility.categories.map(function(category) {
          return uiText('category.' + category, category);
        }).join(', ') + '</li>' +
      '<li>' + uiText('modal.education', 'Education') + ': ' +
        scheme.eligibility.education.map(function(level) {
          return displayLabel('educationLevels', level);
        }).join(', ') + '</li>' +
    '</ul>' +
    '<h3>📄 ' + uiText('modal.documents', 'Documents to prepare (confirm official requirements)') + '</h3>' +
    '<p>' + uiText('modal.documentsNote', 'Document requirements can vary by course, state, and application year. Confirm the current list on the official portal.') + '</p>' +
    '<ul>' + docsHtml + '</ul>' +
    '<h3>📝 ' + uiText('modal.applicationSteps', 'Application guidance') + '</h3>' +
    applicationStepsHtml +
    verificationSourceHtml +
    '<a href="' + scheme.link + '" target="_blank" rel="noopener noreferrer" class="apply-btn">' +
      uiText('modal.openPortal', 'Open Official Portal / Scheme Details') + ' →</a>';

  modalBg.style.display = 'flex';
  modalCloseBtn.focus();
}

function closeModal() {
  modalBg.style.display = 'none';
  openSchemeId = null;
  if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
    lastFocusedElement.focus();
  }
}

modalCloseBtn.addEventListener('click', closeModal);

modalBg.addEventListener('click', function(e) {
  if (e.target === modalBg) {
    closeModal();
  }
});

document.addEventListener('keydown', function(e) {
  if (modalBg.style.display !== 'flex') return;
  if (e.key === 'Escape') {
    closeModal();
    return;
  }
  if (e.key !== 'Tab') return;

  var focusable = modalBg.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
  if (!focusable.length) {
    e.preventDefault();
    modalBg.querySelector('.modal-box').focus();
    return;
  }
  var first = focusable[0];
  var last = focusable[focusable.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
});

window.addEventListener('online', updateNetworkStatus);
window.addEventListener('offline', updateNetworkStatus);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', function(event) {
    if (event.data && event.data.type === 'CACHE_UPDATE_FAILED') {
      cacheUpdateFailed = true;
      updateNetworkStatus();
    }
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function() {
    navigator.serviceWorker.register('./sw.js')
      .then(function(registration) {
        return registration.update().catch(function(error) {
          cacheUpdateFailed = true;
          console.error('Could not check for app updates:', error);
          updateNetworkStatus();
        });
      })
      .catch(function(error) {
        cacheUnavailable = true;
        console.error('Could not register the offline cache:', error);
        updateNetworkStatus();
      });
  });
}