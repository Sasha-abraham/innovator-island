
const INIT_API = "https://jckhq7kvfb.execute-api.us-east-1.amazonaws.com/Prod/InitState";
const UPLOAD_API = "https://jckhq7kvfb.execute-api.us-east-1.amazonaws.com/Prod/Upload";
const PHOTOS_API = "https://jckhq7kvfb.execute-api.us-east-1.amazonaws.com/Prod/Photos";
const RFID_API = "https://jckhq7kvfb.execute-api.us-east-1.amazonaws.com/Prod/RFID/Scan";
let allLocations = [], activeFilter = 'all';
const rideWaitTimes = Object.create(null);

function getLiveRide(item) {
  const id = String(item.rideId || item.sortKey || item.id || '');
  return rideWaitTimes[id] || null;
}

function isRideInService(value) {
  if (value === true || value === 1) return true;
  return ['true', '1', 'open', 'running', 'active', 'inservice', 'in service']
    .includes(String(value).trim().toLowerCase());
}

function applyRideSummary(message) {
  if (!message || message.type !== 'summary') return;

  let rides = message.msg;
  if (typeof rides === 'string') {
    try { rides = JSON.parse(rides); }
    catch (error) {
      console.error('Could not parse ride summary:', error);
      return;
    }
  }

  if (!Array.isArray(rides)) {
    console.warn('Realtime summary did not contain a ride array.');
    return;
  }

  for (const ride of rides) {
    if (!ride || !ride.rideId) continue;
    rideWaitTimes[String(ride.rideId)] = ride;
  }

  render();

  if (activeRfidItem && !locationModal.hidden) {
    const updated = allLocations.find(item =>
      String(item.rideId || item.sortKey || item.id || '') ===
      String(activeRfidItem.rideId || activeRfidItem.sortKey || activeRfidItem.id || '')
    );
    if (updated) {
      const live = getLiveRide(updated);
      const wait = live && Number.isFinite(Number(live.wait))
        ? `${Number(live.wait)} min`
        : 'Unavailable';
      const operation = live
        ? (isRideInService(live.inService) ? 'Operating' : 'Not operating')
        : 'Waiting for live data';
      const waitNode = document.getElementById('modal-live-wait');
      const operationNode = document.getElementById('modal-live-operation');
      if (waitNode) waitNode.textContent = `Wait: ${wait}`;
      if (operationNode) operationNode.textContent = operation;
    }
  }
}

function startRealtimeUpdates() {
  const status = document.getElementById('realtime-status');

  if (!window.PlaylandRealtime) {
    if (status) status.textContent = 'Live updates unavailable';
    console.error('Playland realtime bundle did not load.');
    return;
  }

  window.PlaylandRealtime.connect(
    applyRideSummary,
    state => {
      if (status) status.textContent = `Live ride updates: ${state}`;
    }
  );
}
const $ = id => document.getElementById(id);
function normalType(item){const raw=String(item.type||item.sortKey||'').toLowerCase();if(raw.includes('ride')||raw.includes('attraction'))return 'ride';if(raw.includes('dining')||raw.includes('food')||raw.includes('restaurant')||raw.includes('drink'))return 'dining';if(raw.includes('restroom')||raw.includes('toilet')||raw.includes('bathroom'))return 'restroom';if(raw.includes('atm')||raw.includes('cash'))return 'atm';return raw||'facility'}
function displayType(type){return ({ride:'Ride / attraction',dining:'Food & drink',restroom:'Restroom',atm:'ATM'})[type]||type.replace(/[_-]/g,' ')}
function iconFor(type){return ({ride:'RIDE',dining:'DINE',restroom:'WC',atm:'ATM'})[type]||'INFO'}
function getImage(item){return item.thumbnail||item.image||item.imageUrl||item.photoUrl||''}
function safe(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function render() {
  const query = $('search').value.trim().toLowerCase();
  const list = allLocations.filter(item => {
    const type = normalType(item);
    const searchable = [
      item.name, item.message, item.type, item.map, item.sortKey
    ].join(' ').toLowerCase();
    return (activeFilter === 'all' || type === activeFilter) &&
      searchable.includes(query);
  });

  $('result-count').innerHTML =
    `Showing <strong>${list.length}</strong> of <strong>${allLocations.length}</strong> locations`;

  if (!list.length) {
    $('cards').innerHTML =
      '<div class="empty">No locations match that search. Try another term or category.</div>';
    return;
  }

  $('cards').innerHTML = list.map((item, i) => {
    const type = normalType(item);
    const img = getImage(item);
    const name = item.name || item.sortKey || 'Park location';
    const description = item.message ||
      ({
        ride: 'Get ready for a memorable ride through the park.',
        dining: 'Take a break and refuel for your next adventure.',
        restroom: 'A convenient facility located around the park.',
        atm: 'Cash access available here.'
      })[type] || 'A useful stop during your visit.';

    const detail = item.seatingCapacity
      ? `${item.seatingCapacity} seats`
      : item.frequencyMins
        ? `Every ${item.frequencyMins} min`
        : item.map ? `Park map · ${item.map}` : 'Explore this location';

    const live = type === 'ride' ? getLiveRide(item) : null;
    const hasWait = live && live.wait !== null &&
      live.wait !== undefined && Number.isFinite(Number(live.wait));
    const waitText = hasWait ? `${Number(live.wait)} min wait` : 'Wait: —';
    const operationText = live
      ? (isRideInService(live.inService) ? 'Operating' : 'Not operating')
      : 'Awaiting live data';

    return `<article class="card" role="button" tabindex="0"
      data-location-index="${allLocations.indexOf(item)}"
      aria-label="View details for ${safe(name)}">
      <div class="card-image"
        style="background:${[
          'linear-gradient(130deg,#c7edf1,#68c4df)',
          'linear-gradient(130deg,#fbe6c2,#f3a88c)',
          'linear-gradient(130deg,#e4edc8,#9acb9b)'
        ][i % 3]}">
        <span class="card-art">${safe(iconFor(type))}</span>
        ${img ? `<img src="${safe(img)}" alt="${safe(name)}"
          loading="lazy" onerror="this.remove()">` : ''}
        <span class="card-tag">${safe(displayType(type))}</span>
        <span class="card-arrow" aria-hidden="true">↗</span>
      </div>
      <div class="card-body">
        <div class="card-meta">
          <span>${safe(displayType(type))}</span>
          <span class="status">${type === 'ride' && live
            ? safe(operationText) : 'In directory'}</span>
        </div>
        <h3>${safe(name)}</h3>
        <p>${safe(description)}</p>
        ${type === 'ride' ? `
          <div class="ride-live" aria-label="Live ride information">
            <strong class="ride-wait">${safe(waitText)}</strong>
            <span class="ride-operation">${safe(operationText)}</span>
          </div>` : ''}
        <div class="card-foot">
          <span>${safe(detail)}</span>
          <strong>VIEW DETAILS&nbsp; ↗</strong>
        </div>
      </div>
    </article>`;
  }).join('');
}

async function loadParkData(){try{$('live-status').textContent='Connecting';const response=await fetch(INIT_API);if(!response.ok)throw new Error(`API returned ${response.status}`);const data=await response.json();let payload=data;if(data.body){try{payload=typeof data.body==='string'?JSON.parse(data.body):data.body}catch{payload=data}}let rows=payload.result??payload.Items??payload.items??payload.locations??[];if(rows&& !Array.isArray(rows) && Array.isArray(rows.Items))rows=rows.Items;if(rows&& !Array.isArray(rows) && Array.isArray(rows.items))rows=rows.items;if(!Array.isArray(rows)&&Array.isArray(payload))rows=payload;if(!Array.isArray(rows))throw new Error('Unexpected API response format: could not find a locations array.');allLocations=rows.filter(item=>String(item.partitionKey||'').toLowerCase()==='locations'||(!item.partitionKey&&item.name));
const rideSelect=$('photo-ride');
const rides=allLocations.filter(item=>normalType(item)==='ride');
rideSelect.innerHTML='<option value="">Choose a ride…</option>'+rides.map(ride=>{
  const id=ride.rideId||ride.id||ride.sortKey||ride.name;
  const name=ride.name||ride.sortKey||'Park ride';
  return `<option value="${safe(id)}" data-name="${safe(name)}">${safe(name)}</option>`;
}).join('');
$('ride-count').textContent=rides.length;$('facility-count').textContent=allLocations.filter(x=>normalType(x)!=='ride').length;$('live-status').textContent='Connected';render()}catch(error){$('live-status').textContent='Offline';$('cards').innerHTML=`<div class="empty">The park directory could not load right now.<br><br><strong>${safe(error.message)}</strong><br><br>Check your connection and refresh the page.</div>`;$('result-count').textContent='Live directory unavailable'}}
document.querySelectorAll('.filter').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.filter').forEach(b=>{b.classList.remove('active');b.setAttribute('aria-selected','false')});button.classList.add('active');button.setAttribute('aria-selected','true');activeFilter=button.dataset.filter;render()}));$('search').addEventListener('input',render);document.querySelectorAll('[data-nav-filter]').forEach(link=>link.addEventListener('click',()=>{activeFilter=link.dataset.navFilter;document.querySelectorAll('.filter').forEach(b=>{const active=b.dataset.filter===activeFilter;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active))});render()}));

let selectedFile = null;
const photoFile = $('photo-file');
const photoRide = $('photo-ride');
const uploadButton = $('upload-btn');

function updateUploadReadyState() {
  uploadButton.disabled = !(selectedFile && photoRide.value);

  if (!selectedFile) {
    $('upload-status').textContent =
      'Choose a JPEG image to get started.';
  } else if (!photoRide.value) {
    $('upload-status').textContent =
      'Select the ride associated with your photo.';
  } else {
    $('upload-status').textContent =
      `Selected: ${selectedFile.name} · ${(selectedFile.size / 1024 / 1024).toFixed(2)} MB`;
  }
}

photoRide.addEventListener('change', updateUploadReadyState);

photoFile.addEventListener('change', event => {
  selectedFile = event.target.files?.[0] || null;

  if (selectedFile && selectedFile.type !== 'image/jpeg') {
    selectedFile = null;
    event.target.value = '';
    $('upload-status').textContent =
      'Please select a JPEG image (.jpg or .jpeg).';
  }

  uploadButton.textContent = 'UPLOAD PHOTO  ↗';
  updateUploadReadyState();
});

uploadButton.addEventListener('click', async () => {
  if (!selectedFile || !photoRide.value) return;

  const button = uploadButton;
  const file = selectedFile;
  const rideId = photoRide.value;
  const rideOption = photoRide.selectedOptions[0];
  const rideName =
    rideOption.dataset.name || rideOption.textContent.trim();

  let uploadedToS3 = false;

  button.disabled = true;
  button.textContent = 'UPLOADING…';

  try {
    $('upload-status').textContent =
      'Requesting a secure upload URL…';

    const response = await fetch(UPLOAD_API);

    if (!response.ok) {
      throw new Error(`Upload API returned ${response.status}`);
    }

    const apiData = await response.json();
    const details = apiData.body
      ? (typeof apiData.body === 'string'
          ? JSON.parse(apiData.body)
          : apiData.body)
      : apiData;

    if (!details.uploadURL || !details.photoFilename) {
      throw new Error('The API response is missing upload details.');
    }

    $('upload-status').textContent =
      'Uploading photo to secure storage…';

    const uploaded = await fetch(details.uploadURL, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: file
    });

    if (!uploaded.ok) {
      throw new Error(`Storage upload returned ${uploaded.status}`);
    }

    uploadedToS3 = true;

    $('upload-status').textContent =
      'Photo uploaded. Saving its ride association…';

    const metadataResponse = await fetch(UPLOAD_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        photoFilename: details.photoFilename,
        rideId,
        rideName
      })
    });

    if (!metadataResponse.ok) {
      throw new Error(
        `Photo metadata save returned ${metadataResponse.status}`
      );
    }

    selectedFile = null;
    photoFile.value = '';
    button.textContent = 'UPLOAD COMPLETE';

    updateUploadReadyState();

    $('upload-status').textContent =
      `Photo uploaded and associated with ${rideName}.`;
    await loadPhotoGallery();

  } catch (error) {
    $('upload-status').textContent = uploadedToS3
      ? `Photo reached S3, but its ride association could not be saved: ${error.message}`
      : `Upload failed: ${error.message}`;

    button.textContent = 'TRY AGAIN';
    button.disabled = !(selectedFile && photoRide.value);

    console.error('Photo upload error:', error);
  }
});

async function loadPhotoGallery() {
  const grid = document.getElementById('photo-gallery-grid');
  const status = document.getElementById('photo-gallery-status');
  if (!grid || !status) return;

  try {
    const response = await fetch(PHOTOS_API);
    if (!response.ok) throw new Error(`Photos API returned ${response.status}`);

    const payload = await response.json();
    const photos = Array.isArray(payload.photos) ? payload.photos : [];
    grid.replaceChildren();

    if (photos.length === 0) {
      status.textContent = 'No photos yet. Upload the first park memory!';
      return;
    }

    status.textContent = `${photos.length} park photo${photos.length === 1 ? '' : 's'}`;

    photos.forEach(photo => {
      const card = document.createElement('article');
      card.className = 'photo-card';

      const img = document.createElement('img');
      img.src = photo.photoURL;
      img.alt = `Photo from ${photo.rideName || 'a park ride'}`;
      img.loading = 'lazy';

      const info = document.createElement('div');
      info.className = 'photo-card-info';

      const title = document.createElement('h3');
      title.textContent = photo.rideName || 'Park ride';

      const date = document.createElement('p');
      const parsedDate = new Date(photo.uploadedAt);
      date.textContent = Number.isNaN(parsedDate.getTime())
        ? 'Upload date unavailable'
        : `Uploaded ${parsedDate.toLocaleString()}`;

      info.append(title, date);
      card.append(img, info);
      grid.append(card);
    });
  } catch (error) {
    status.textContent = `Couldn't load park photos: ${error.message}`;
  }
}

loadParkData();
startRealtimeUpdates();

// Open attraction details when a directory card is clicked.
const locationModal = document.getElementById('location-modal');
const locationModalContent = document.getElementById('location-modal-content');
let previousCard = null;
let activeRfidItem = null;

function openLocationDetails(item, card) {
  if (!item) return;
  activeRfidItem = item;
  previousCard = card;

  const name = item.name || item.sortKey || 'Park location';
  const type = normalType(item);
  const live = type === 'ride' ? getLiveRide(item) : null;
  const description = item.message ||
    'Explore this location during your visit.';
  const img = getImage(item);
  const lat = item.latitude ?? item.lat ?? item.Latitude;
  const lng = item.longitude ?? item.lng ?? item.Longitude;
  const hasCoordinates =
    lat !== undefined && lat !== null && lat !== '' &&
    lng !== undefined && lng !== null && lng !== '' &&
    Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  const destination = hasCoordinates
    ? `${lat},${lng}`
    : '12.9716,77.5946';
  const directionsUrl =
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
  const navigationNote = hasCoordinates
    ? 'Directions to this attraction'
    : 'DEMO ONLY: sample destination in Bengaluru, India';
  const facts = [
    item.seatingCapacity ? 'Seating capacity: ' + item.seatingCapacity : '',
    item.frequencyMins ? 'Frequency: every ' + item.frequencyMins + ' minutes' : ''
  ].filter(Boolean);

  locationModalContent.innerHTML = `
    ${img ? `<img class="location-detail-image" src="${safe(img)}"
      alt="${safe(name)}" onerror="this.remove()">` : ''}
    <p>${safe(displayType(type))}</p>
    <h2 id="location-modal-title">${safe(name)}</h2>
    <p>${safe(description)}</p>
    ${type === 'ride' ? `
      <div class="ride-live" aria-label="Live ride information">
        <strong class="ride-wait" id="modal-live-wait">${
          live && live.wait !== null && live.wait !== undefined &&
          Number.isFinite(Number(live.wait))
            ? `Wait: ${Number(live.wait)} min`
            : 'Wait: unavailable'
        }</strong>
        <span class="ride-operation" id="modal-live-operation">${
          live
            ? (isRideInService(live.inService) ? 'Operating' : 'Not operating')
            : 'Waiting for live data'
        }</span>
      </div>` : ''}
    ${facts.length
      ? `<ul>${facts.map(fact => `<li>${safe(fact)}</li>`).join('')}</ul>`
      : ''}
    <div class="navigation-action">
      <button type="button" class="directions-button"
        onclick="window.open('${directionsUrl}', '_blank', 'noopener,noreferrer')">
        📍 GET DIRECTIONS ↗
      </button>
      <p class="navigation-note">${navigationNote}</p>
    </div>
    ${type === 'ride' ? `
    <div class="navigation-action">
      <button type="button" class="directions-button" onclick="recordRfidScan('ENTRY')">
        SIMULATE ENTRY ↻
      </button>
      <button type="button" class="directions-button" onclick="recordRfidScan('EXIT')">
        SIMULATE EXIT ↻
      </button>
      <p class="navigation-note" id="rfid-status" role="status">Demo mode · Entry starts a ride session; exit records its duration.</p>
    </div>` : ''}
  `;

  locationModal.hidden = false;
  document.getElementById('location-modal-close').focus();
}

async function recordRfidScan(action) {
  if (!activeRfidItem) return;

  const item = activeRfidItem;
  const status = document.getElementById('rfid-status');
  const rideId = String(item.sortKey || item.id || '');

  if (normalType(item) !== 'ride') {
    if (status) status.textContent = 'RFID ride tracking is available for rides only.';
    return;
  }

  if (!rideId) {
    if (status) status.textContent = 'Could not identify this ride.';
    return;
  }

  const buttons = locationModalContent.querySelectorAll(
    'button[onclick^="recordRfidScan"]'
  );
  buttons.forEach(button => button.disabled = true);

  if (status) status.textContent = `Sending ${action.toLowerCase()} scan to AWS…`;

  try {
    const response = await fetch(RFID_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        visitorId: 'DEMO-VISITOR-001',
        rideId,
        rideName: item.name || rideId,
        readerId: `SIM-${action}-${rideId}`
      })
    });

    const envelope = await response.json();
    const result = envelope.body
      ? (typeof envelope.body === 'string'
          ? JSON.parse(envelope.body)
          : envelope.body)
      : envelope;

    if (!response.ok || (envelope.statusCode && envelope.statusCode >= 400)) {
      throw new Error(result.error || `API returned ${response.status}`);
    }

    if (action === 'EXIT' && Number.isFinite(Number(result.durationSeconds))) {
      const seconds = Number(result.durationSeconds);
      const duration = `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
      status.textContent = `${result.message} Ride duration: ${duration}.`;
    } else {
      status.textContent = result.message || `${action} scan recorded in AWS.`;
    }
  } catch (error) {
    if (status) {
      status.textContent = `RFID ${action} failed: ${error.message}`;
    }
  } finally {
    buttons.forEach(button => button.disabled = false);
  }
}
function closeLocationDetails() {
  locationModal.hidden = true;
  if (previousCard) previousCard.focus();
}

document.getElementById('cards').addEventListener('click', event => {
  const card = event.target.closest('.card[data-location-index]');
  if (!card || event.target.closest('a, button')) return;
  openLocationDetails(allLocations[Number(card.dataset.locationIndex)], card);
});

document.getElementById('cards').addEventListener('keydown', event => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const card = event.target.closest('.card[data-location-index]');
  if (!card) return;
  event.preventDefault();
  openLocationDetails(allLocations[Number(card.dataset.locationIndex)], card);
});

document.getElementById('location-modal-close')
  .addEventListener('click', closeLocationDetails);

locationModal.addEventListener('click', event => {
  if (event.target === locationModal) closeLocationDetails();
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !locationModal.hidden) closeLocationDetails();
});

