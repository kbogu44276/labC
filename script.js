// LAB C — Puzzle z mapy (Leaflet + Geolocation + Notifications + Export do canvas + podział 4x4 + DnD)

let map;
let myMarker = null;

const btnLoc = document.getElementById("btnLoc");
const btnExport = document.getElementById("btnExport");
const coordsEl = document.getElementById("coords");

const rasterPreview = document.getElementById("rasterPreview");
const rasterCtx = rasterPreview.getContext("2d");

const trayTiles = document.getElementById("trayTiles");
const boardGrid = document.getElementById("boardGrid");

const SIZE = 512;      // rozmiar rastra (canvas)
const GRID = 4;        // 4x4 = 16
const TILE = SIZE / GRID;

let tiles = [];        // { idx, canvasEl }
let placed = new Array(GRID * GRID).fill(null); // placed[cellIndex] = tileIndex

init();

function init() {
    initMap();
    initBoardCells();
    wireUi();
}

function initMap() {
    map = L.map("map").setView([52.2297, 21.0122], 13); // Warszawa startowo

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap"
    }).addTo(map);
}

function initBoardCells() {
    boardGrid.innerHTML = "";
    for (let i = 0; i < GRID * GRID; i++) {
        const cell = document.createElement("div");
        cell.className = "cell";
        cell.dataset.index = String(i);

        cell.addEventListener("dragover", (e) => e.preventDefault());
        cell.addEventListener("drop", (e) => onDropToCell(e, cell));

        boardGrid.appendChild(cell);
    }

    // tray jako drop target (żeby oddać puzzle na stół)
    trayTiles.addEventListener("dragover", (e) => e.preventDefault());
    trayTiles.addEventListener("drop", onDropToTray);
}

function wireUi() {
    btnLoc.addEventListener("click", locateMe);
    btnExport.addEventListener("click", exportMapToRasterAndMakePuzzle);
}

function requestNotificationPermission(showAlerts) {
    if (!("Notification" in window)) {
        if (showAlerts) alert("Ta przeglądarka nie wspiera Notification API.");
        return;
    }
    if (Notification.permission === "granted") {
        if (showAlerts) alert("Powiadomienia: zgoda już nadana");
        return;
    }
    if (Notification.permission === "denied") {
        if (showAlerts) alert("Powiadomienia są zablokowane w przeglądarce");
        return;
    }
    Notification.requestPermission().then((perm) => {
        if (showAlerts) alert(perm === "granted" ? "Zgoda na powiadomienia" : "Brak zgody na powiadomienia ❌");
    });
}

function locateMe() {
    if (!navigator.geolocation) {
        alert("Geolocation API nie jest dostępne w tej przeglądarce.");
        return;
    }

    navigator.geolocation.getCurrentPosition(
        (pos) => {
            const lat = pos.coords.latitude;
            const lon = pos.coords.longitude;

            coordsEl.textContent = `Twoja lokalizacja: ${lat.toFixed(6)}, ${lon.toFixed(6)}`;

            if (myMarker) myMarker.remove();
            myMarker = L.marker([lat, lon]).addTo(map).openPopup();

            map.setView([lat, lon], 16);
        },
        (err) => {
            alert("Nie udało się pobrać lokalizacji: " + err.message);
        },
        { enableHighAccuracy: true, timeout: 8000 }
    );
}

function exportMapToRasterAndMakePuzzle() {
    // leafletImage() pochodzi z leaflet-image
    if (typeof leafletImage !== "function") {
        alert("Brakuje biblioteki leaflet-image. Sprawdź, czy wczytuje się poprawnie.");
        return;
    }

    // eksport widoku mapy do canvas
    leafletImage(map, (err, canvas) => {
        if (err) {
            alert("Błąd eksportu mapy: " + err);
            return;
        }

        // skopiuj do naszego rastra 512x512 (skalowanie do kwadratu)
        rasterCtx.clearRect(0, 0, SIZE, SIZE);
        rasterCtx.drawImage(canvas, 0, 0, SIZE, SIZE);

        // zrób puzzle
        makePuzzleFromRaster(rasterPreview);
    });
}

function makePuzzleFromRaster(sourceCanvas) {
    tiles = [];
    placed = new Array(GRID * GRID).fill(null);

    // wyczyść UI
    trayTiles.innerHTML = "";
    [...boardGrid.children].forEach((c) => {
        c.innerHTML = "";
        c.classList.remove("good", "bad");
    });

    // potnij na 16 kawałków -> każdy kawałek jako osobny canvas (draggable)
    for (let idx = 0; idx < GRID * GRID; idx++) {
        const sx = (idx % GRID) * TILE;
        const sy = Math.floor(idx / GRID) * TILE;

        const tileCanvas = document.createElement("canvas");
        tileCanvas.width = TILE;
        tileCanvas.height = TILE;
        tileCanvas.className = "tile";
        tileCanvas.draggable = true;
        tileCanvas.dataset.index = String(idx);

        const tctx = tileCanvas.getContext("2d");
        tctx.drawImage(sourceCanvas, sx, sy, TILE, TILE, 0, 0, TILE, TILE);

        tileCanvas.addEventListener("dragstart", onDragStartTile);

        tiles.push({ idx, el: tileCanvas });
    }

    // wymieszaj i wrzuć na stół
    shuffle(tiles);
    tiles.forEach((t) => trayTiles.appendChild(t.el));
}

function onDragStartTile(e) {
    const idx = e.target.dataset.index;
    e.dataTransfer.setData("text/plain", idx);
}

function onDropToTray(e) {
    e.preventDefault();
    const tileIdx = e.dataTransfer.getData("text/plain");
    if (tileIdx === "") return;

    const tileEl = findTileElByIndex(tileIdx);
    if (!tileEl) return;

    // jeśli był na planszy, usuń z placed
    removeTileFromPlaced(tileEl);

    trayTiles.appendChild(tileEl);
    refreshBoardValidation();
}

function onDropToCell(e, cell) {
    e.preventDefault();
    const tileIdx = e.dataTransfer.getData("text/plain");
    if (tileIdx === "") return;

    const tileEl = findTileElByIndex(tileIdx);
    if (!tileEl) return;

    const cellIndex = Number(cell.dataset.index);

    // jeśli w tej komórce coś jest -> przerzuć na stół
    if (cell.firstChild) {
        const existing = cell.firstChild;
        removeTileFromPlaced(existing);
        trayTiles.appendChild(existing);
        cell.innerHTML = "";
    }

    // jeśli kafelek był w innej komórce -> wyczyść tamtą komórkę
    clearTileFromAnyCell(tileEl);

    // wstaw do komórki
    cell.innerHTML = "";
    cell.appendChild(tileEl);

    // zapisz stan
    placed[cellIndex] = Number(tileEl.dataset.index);

    refreshBoardValidation();
    checkWin();
}

function refreshBoardValidation() {
    [...boardGrid.children].forEach((cell) => {
        const cellIndex = Number(cell.dataset.index);
        const tile = cell.firstChild;
        cell.classList.remove("good", "bad");

        if (!tile) return;

        const tileIndex = Number(tile.dataset.index);
        if (tileIndex === cellIndex) cell.classList.add("good");
        else cell.classList.add("bad");
    });
}

function showWinNotification() {
    if (!("Notification" in window)) {
        alert("Puzzle ułożone poprawnie");
        return;
    }

    if (Notification.permission === "granted") {
        new Notification("Gratulacje!", {
            body: "Wszystkie puzzle zostały ułożone poprawnie"
        });
        return;
    }

    if (Notification.permission === "denied") {
        alert("Puzzle ułożone poprawnie (powiadomienia zablokowane)");
        return;
    }

    // permission === "default" → DOPIERO TERAZ pytamy o zgodę
    Notification.requestPermission().then((permission) => {
        if (permission === "granted") {
            new Notification("LAB C — Gratulacje!", {
                body: "Ułożyłaś wszystkie puzzle poprawnie"
            });
        } else {
            alert("Puzzle ułożone poprawnie");
        }
    });
}


function checkWin() {
    // wygrana: każdy cell ma tile i tileIndex === cellIndex
    for (let i = 0; i < GRID * GRID; i++) {
        const cell = boardGrid.children[i];
        if (!cell.firstChild) return;
        const tileIndex = Number(cell.firstChild.dataset.index);
        if (tileIndex !== i) return;
    }

    // Wygrana!
    console.log("Puzzle ułożone poprawnie");

    showWinNotification();

}

function findTileElByIndex(idxStr) {
    const idx = Number(idxStr);
    const item = tiles.find((t) => t.idx === idx);
    return item ? item.el : null;
}

function clearTileFromAnyCell(tileEl) {
    [...boardGrid.children].forEach((cell, i) => {
        if (cell.firstChild === tileEl) {
            cell.innerHTML = "";
            placed[i] = null;
            cell.classList.remove("good", "bad");
        }
    });
}

function removeTileFromPlaced(tileEl) {
    const tileIndex = Number(tileEl.dataset.index);
    for (let i = 0; i < placed.length; i++) {
        if (placed[i] === tileIndex) placed[i] = null;
    }
}

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
}
