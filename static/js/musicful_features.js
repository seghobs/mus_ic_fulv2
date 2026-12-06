async function featureRequest(url, options = {}) {
    const response = await fetch(url, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'İşlem tamamlanamadı.');
    return data;
}

async function optimizeMusicStyle(button) {
    const input = document.getElementById('songStyle');
    const panel = document.getElementById('styleSuggestion');
    const output = document.getElementById('suggestedStyle');
    if (!input.value.trim()) { input.focus(); return; }
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = 'İyileştiriliyor…';
    panel.classList.add('hidden');
    try {
        const data = await featureRequest('/api/features/style-optimize', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: input.value })
        });
        output.value = data.style;
        panel.classList.remove('hidden');
    } catch (error) {
        showNotification('Stil iyileştirilemedi', error.message, 'error');
    } finally {
        button.disabled = false;
        button.textContent = 'Stili iyileştir';
        if (typeof loadRights === 'function') loadRights();
    }
}

function applySuggestedStyle() {
    const input = document.getElementById('songStyle');
    const value = document.getElementById('suggestedStyle').value;
    if (Array.from(value).length > 800) {
        showNotification('Stili kısalt', 'Öneriyi 800 karaktere indirip tekrar uygula.', 'error');
        return;
    }
    input.value = value;
    state.style = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('styleSuggestion').classList.add('hidden');
}

async function prepareWav(songId, button) {
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = 'WAV hazırlanıyor…';
    try {
        const data = await featureRequest('/api/features/wav/' + encodeURIComponent(songId), { method: 'POST' });
        const link = document.createElement('a');
        link.href = data.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = button.className;
        link.textContent = 'WAV indir';
        button.replaceWith(link);
    } catch (error) {
        button.disabled = false;
        button.textContent = 'WAV';
        showNotification('WAV hazırlanamadı', error.message, 'error');
    } finally {
        if (typeof loadRights === 'function') loadRights();
    }
}

let recordPage = 1;
let recordRequest = 0;
let recordPlaylist = null;

function openAccountRecords() {
    document.getElementById('accountRecords').showModal();
    showAccountRecordList();
}

function showAccountRecordList() {
    recordPlaylist = null;
    loadAccountRecords(1);
}

async function loadAccountRecords(page) {
    const version = ++recordRequest;
    const kind = document.getElementById('recordKind').value;
    const playlist = recordPlaylist;
    document.getElementById('recordsBack').hidden = !playlist;
    const container = document.getElementById('recordItems');
    const prev = document.getElementById('recordsPrev');
    const next = document.getElementById('recordsNext');
    prev.disabled = next.disabled = true;
    container.innerHTML = '<div class="feature-empty"><i class="fa-solid fa-spinner fa-spin"></i><p>Kayıtların getiriliyor…</p></div>';
    try {
        const path = playlist
            ? '/api/features/playlist/' + encodeURIComponent(playlist.id) + '/songs'
            : '/api/features/lists/' + kind;
        const data = await featureRequest(path + '?page=' + page, {cache: 'no-store'});
        if (version !== recordRequest) return;
        recordPage = data.page;
        document.getElementById('recordPageLabel').textContent = playlist
            ? `${playlist.title || playlist.name || 'Çalma listesi'} · Sayfa ${recordPage}`
            : 'Sayfa ' + recordPage;
        container.replaceChildren();
        if (!data.items.length) container.innerHTML = '<div class="feature-empty"><i class="fa-regular fa-folder-open"></i><h4>Henüz bir kayıt yok</h4><p>Bu listedeki hareketler burada görünecek.</p></div>';
        const labels = {created_at_unix:'Tarih',scene_description:'İşlem',title:'Başlık',name:'Ad',description:'Açıklama',content:'İçerik',message:'Mesaj',
            created_at:'Tarih',create_time:'Tarih',updated_at:'Güncelleme',date:'Tarih',time:'Tarih',
            credits:'Kredi',credit:'Kredi',amount:'Miktar',consume:'Harcama',cost:'Maliyet',balance:'Bakiye',
            scene:'İşlem',scene_type:'İşlem türü',type:'Tür',status:'Durum',song_count:'Şarkı sayısı',
            count:'Adet',song_title:'Şarkı',remark:'Açıklama',reason:'Açıklama',change:'Değişim',points:'Puan',used:'Kullanılan'};
        for (const item of data.items) {
            const card = document.createElement('div');
            card.className = 'record-card';
            for (const [key, value] of Object.entries(item)) {
                if (!labels[key] || value === '') continue;
                if (key === 'scene_type' && item.scene_description) continue;
                const line = document.createElement('p');
                let display = key === 'created_at_unix' ? new Date(Number(value) * 1000).toLocaleString('tr-TR') : value;
                if (key === 'scene_description' && value === '歌曲生成·创建（V3.0）') display = 'Şarkı oluşturma (V3.0)';
                line.className = 'record-line';
                const label = document.createElement('span');
                label.className = 'record-label';
                label.textContent = labels[key];
                const content = document.createElement('span');
                content.className = 'record-value';
                content.textContent = display;
                if (['credits', 'credit', 'amount', 'consume', 'cost'].includes(key)) {
                    content.classList.add('record-amount');
                    content.textContent = `${display} kredi`;
                }
                line.appendChild(label);
                line.appendChild(content);
                card.appendChild(line);
            }
            if (!card.childElementCount) card.textContent = 'Kayıt ' + (item.id || '');
            if (kind === 'playlists' && !playlist && item.id != null) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'shadcn-button-secondary px-3 py-2 mt-2 text-xs';
                button.textContent = 'Şarkıları göster';
                button.addEventListener('click', () => {
                    recordPlaylist = item;
                    loadAccountRecords(1);
                });
                card.appendChild(button);
            }
            container.appendChild(card);
        }
        prev.disabled = recordPage <= 1;
        next.disabled = !data.has_more;
    } catch (error) {
        if (version === recordRequest) container.textContent = error.message;
    }
}

let librarySearchTimer;
function searchMusicLibrary() {
    clearTimeout(librarySearchTimer);
    librarySearchTimer = setTimeout(() => loadAllSongs(), 350);
}

let songDetailsRequest = 0;
let selectedSongDetails;

function renderSongFavorite(favorite) {
    const button = document.getElementById('songFavorite');
    button.textContent = favorite ? 'Favoriden çıkar' : 'Favoriye ekle';
    button.setAttribute('aria-pressed', String(favorite));
}

async function openSongDetails(songId) {
    const requestId = ++songDetailsRequest;
    const form = document.getElementById('songDetailsForm');
    const message = document.getElementById('songDetailsMessage');
    const controls = form.querySelector('fieldset');
    selectedSongDetails = null;
    form.reset();
    controls.disabled = true;
    document.getElementById('splitSongButton').disabled = true;
    document.getElementById('splitSongMessage').textContent = '';
    document.getElementById('splitSongTracksResult').replaceChildren();
    renderSongFavorite(false);
    message.textContent = 'Şarkı ayrıntıları alınırken bekle…';
    document.getElementById('songDetails').showModal();
    try {
        const id = knownSongs[songId]?.id;
        if (id == null || String(id) === '') throw new Error('Şarkı kimliği bulunamadı. Kütüphaneyi yenile.');
        const url = '/api/features/song/' + encodeURIComponent(id);
        const details = await featureRequest(url, {cache: 'no-store'});
        if (requestId !== songDetailsRequest) return;
        for (const name of ['title', 'style', 'lyrics']) form.elements[name].value = details[name];
        selectedSongDetails = {...details, url, songId};
        renderSongFavorite(details.favorite);
        controls.disabled = false;
        const key = details.account + ':' + songId;
        const tracks = completedSongSplits.get(key);
        document.getElementById('splitSongButton').disabled = Boolean(tracks) || pendingSongSplits.has(key);
        if (tracks) renderSplitTracks(tracks);
        if (pendingSongSplits.has(key)) document.getElementById('splitSongMessage').textContent = 'Vokal ve enstrüman ayrılıyor…';
        message.textContent = '';
    } catch (error) {
        if (requestId === songDetailsRequest) message.textContent = error.message;
    }
}

const pendingSongSplits = new Set();
const completedSongSplits = new Map();

function renderSplitTracks(tracks) {
    const container = document.getElementById('splitSongTracksResult');
    container.replaceChildren();
    for (const [name, label] of [['vocals', 'Vokal'], ['background', 'Enstrüman']]) {
        const row = document.createElement('div');
        const source = '/api/stem-audio?url=' + encodeURIComponent(tracks[name]);
        const audio = document.createElement('audio');
        audio.className = 'w-full';
        audio.controls = true;
        audio.preload = 'none';
        audio.src = source;
        audio.setAttribute('aria-label', label);
        const link = document.createElement('a');
        link.href = source;
        link.download = label + '.wav';
        link.className = 'inline-block text-sm underline mt-1';
        link.textContent = label + ' WAV dosyasını indir';
        row.append(audio, link);
        container.appendChild(row);
    }
    document.getElementById('splitSongMessage').textContent = 'İki ses dosyası hazır.';
}

async function splitSongTracks() {
    const details = selectedSongDetails;
    const button = document.getElementById('splitSongButton');
    if (!details || button.disabled) return;
    const key = details.account + ':' + details.songId;
    const message = document.getElementById('splitSongMessage');
    if (pendingSongSplits.has(key)) {
        message.textContent = 'Bu şarkı için ayırma işlemi sürüyor.';
        return;
    }
    pendingSongSplits.add(key);
    button.disabled = true;
    message.textContent = 'Vokal ve enstrüman ayrılıyor…';
    try {
        const data = await featureRequest('/api/features/stems/' + encodeURIComponent(details.songId), {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({account: details.account})
        });
        completedSongSplits.set(key, data.tracks);
        if (selectedSongDetails?.account !== details.account || selectedSongDetails?.songId !== details.songId) return;
        renderSplitTracks(data.tracks);
        button.disabled = true;
    } catch (error) {
        if (selectedSongDetails?.account === details.account && selectedSongDetails?.songId === details.songId) {
            button.disabled = false;
            message.textContent = error.message;
        }
    } finally {
        pendingSongSplits.delete(key);
        if (typeof loadRights === 'function') loadRights();
    }
}

async function saveSongDetails(event, toggleFavorite = false) {
    event.preventDefault();
    const details = selectedSongDetails;
    const form = document.getElementById('songDetailsForm');
    const controls = form.querySelector('fieldset');
    if (!details || controls.disabled) return;
    const message = document.getElementById('songDetailsMessage');
    const title = form.elements.title.value.trim();
    if (!toggleFavorite && !title) {
        message.textContent = 'Şarkı adını yaz.';
        return;
    }
    const fields = toggleFavorite ? {favorite: !details.favorite} : {title};
    controls.disabled = true;
    message.textContent = 'Kaydediliyor…';
    try {
        await featureRequest(details.url, {
            method: 'PUT', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({account: details.account, ...fields})
        });
        if (details !== selectedSongDetails) return;
        Object.assign(details, fields);
        renderSongFavorite(details.favorite);
        message.textContent = 'Kaydedildi.';
        loadAllSongs(false, true);
    } catch (error) {
        if (details === selectedSongDetails) message.textContent = error.message;
    } finally {
        if (details === selectedSongDetails) controls.disabled = false;
    }
}
