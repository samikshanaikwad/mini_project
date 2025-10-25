const video = document.getElementById("video");
const drawCanvas = document.getElementById("draw-canvas");
const splashScreen = document.getElementById("splash-screen");
// Create a global state object for cross-script communication
window.appState = { isDrawing: false, isErasing: false, isPausedByVoice: false };

const drawCtx = drawCanvas.getContext("2d");
const cursorCanvas = document.getElementById("cursor-canvas");
const cursorCtx = cursorCanvas.getContext("2d");
const colorPalette = document.getElementById("color-palette");
const undoBtn = document.getElementById("undo-btn");
const redoBtn = document.getElementById("redo-btn");
const clearBtn = document.getElementById("clear-btn");
const saveBtn = document.getElementById("save-btn");
const brushSizeBtns = document.querySelectorAll(".brush-size-btn");

// --- Undo/Redo History ---
let history = [];
let redoStack = [];

git branch -M maindrawCanvas.width = cursorCanvas.width = window.innerWidth;
drawCanvas.height = cursorCanvas.height = window.innerHeight;

let backgroundColor = 'white'; // Define a variable for the background color
window.clearCanvas = function() {
  drawCtx.fillStyle = backgroundColor;
  drawCtx.fillRect(0, 0, drawCanvas.width, drawCanvas.height);
  saveState(); // Save the blank state as the first history item
  redoStack = []; // Clear redo stack on new canvas
}

let isDrawingStroke = false; // Tracks if a continuous line is being drawn
let prevX = 0, prevY = 0;

// --- Cursor Smoothing ---
let smoothX = 0, smoothY = 0;
const SMOOTHING_FACTOR = 0.2; // Lower is smoother but has more "drag". 0.2 is a good starting point.
let isFirstFrame = true;

let brushSize = 5;
const colors = ["black", "red", "green", "blue", "yellow", "purple", "orange"];
let colorIndex = 0;
let brushColor = colors[colorIndex];
window.availableColors = colors; // Expose colors for voice commands

// --- Toolbox Setup ---
colors.forEach((color, index) => {
  const swatch = document.createElement("div");
  swatch.classList.add("color-swatch");
  swatch.style.backgroundColor = color;
  if (index === 0) swatch.classList.add("active");
  swatch.addEventListener("click", () => {
    changeBrushColor(color);
  });
  colorPalette.appendChild(swatch);
});

function changeBrushColor(newColor) {
  if (!colors.includes(newColor)) {
    console.warn(`Color "${newColor}" is not available.`);
    return;
  }

  brushColor = newColor;
  window.appState.isErasing = false; // Changing color exits erasing mode

  // Update active swatch UI
  const currentActive = document.querySelector(".color-swatch.active");
  if (currentActive) currentActive.classList.remove("active");

  // Find the swatch corresponding to the new color and activate it
  const swatches = document.querySelectorAll('.color-swatch');
  const newActiveSwatch = Array.from(swatches).find(sw => sw.style.backgroundColor === newColor);
  if (newActiveSwatch) newActiveSwatch.classList.add('active');
}
window.changeBrushColor = changeBrushColor; // Make it globally accessible

function changeBackgroundColor(newColor) {
  if (!colors.includes(newColor)) {
    console.warn(`Background color "${newColor}" is not available.`);
    return;
  }
  backgroundColor = newColor;
  window.clearCanvas(); // Apply the new background, which also clears the canvas
}
window.changeBackgroundColor = changeBackgroundColor; // Expose for voice commands

function changeBrushSize(size) {
  const sizeMap = {
    'small': 5,
    'medium': 15,
    'large': 30
  };

  const newSize = sizeMap[size.toLowerCase()];

  if (!newSize) {
    console.warn(`Unknown brush size: ${size}`);
    return;
  }

  brushSize = newSize;
  // Update active button UI
  document.querySelector(".brush-size-btn.active")?.classList.remove("active");
  const newActiveBtn = document.querySelector(`.brush-size-btn[data-size="${newSize}"]`);
  if (newActiveBtn) newActiveBtn.classList.add("active");
}
window.changeBrushSize = changeBrushSize; // Make it globally accessible

brushSizeBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const sizeName = Object.keys(sizeMap).find(key => sizeMap[key] === parseInt(btn.dataset.size));
    if (sizeName) changeBrushSize(sizeName);
  });
});
// Set initial active brush size button
document.querySelector(`.brush-size-btn[data-size="${brushSize}"]`).classList.add("active");



clearBtn.addEventListener("click", () => {
  window.clearCanvas();
});

function saveDrawing() {
  const link = document.createElement('a');
  link.download = 'drawing.png';
  // The main canvas shows the mirrored view, so we save the un-mirrored drawCanvas
  link.href = drawCanvas.toDataURL();
  link.click();
}
window.saveDrawing = saveDrawing; // Expose for voice command

saveBtn.addEventListener("click", saveDrawing);
undoBtn.addEventListener("click", undo);
redoBtn.addEventListener("click", redo);

let lastGestureTime = 0;
const GESTURE_COOLDOWN = 500; // 0.5 seconds

// --- New Gesture Detection Helpers ---

function isFingerUp(landmarks, fingerTipIndex) {
  return landmarks[fingerTipIndex].y < landmarks[fingerTipIndex - 2].y;
}

function isThumbUp(landmarks) {
  // For a mirrored right hand, a thumb pointing up will have a smaller x value than its lower joint
  // We also check that the other fingers are down to make it more specific.
  return landmarks[4].x < landmarks[3].x && !isFingerUp(landmarks, 8) && !isFingerUp(landmarks, 12) && !isFingerUp(landmarks, 16) && !isFingerUp(landmarks, 20);
}

function isIndexFingerUp(landmarks) {
  // Check that ONLY the index finger is up. The thumb position is ignored for flexibility.
  return isFingerUp(landmarks, 8) && !isFingerUp(landmarks, 12) && !isFingerUp(landmarks, 16) && !isFingerUp(landmarks, 20);
}

function isIndexAndMiddleUp(landmarks) {
  // Exclusive check: ONLY index and middle fingers are up.
  return isFingerUp(landmarks, 8) && isFingerUp(landmarks, 12) && !isFingerUp(landmarks, 16) && !isFingerUp(landmarks, 20) && !isFingerUp(landmarks, 4); // Thumb check can be added for strictness
}

function isOpenPalm(landmarks) {
  // Exclusive check: All 4 main fingers are up. This is distinct from index-only up.
  return isFingerUp(landmarks, 8) && isFingerUp(landmarks, 12) && isFingerUp(landmarks, 16) && isFingerUp(landmarks, 20) && !isPinching(landmarks);
}

function isPinching(landmarks) {
  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];
  const distance = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
  const areOtherFingersDown = !isFingerUp(landmarks, 12) && !isFingerUp(landmarks, 16) && !isFingerUp(landmarks, 20);
  return distance < 0.05 && areOtherFingersDown;
}

// --- Toolbox Interaction ---
function handleToolboxInteraction(x, y) {
  const elements = document.querySelectorAll('.color-swatch, .brush-size-btn, #undo-btn, #redo-btn, #clear-btn, #save-btn');
  let hoveredElement = null;

  elements.forEach(el => {
    const rect = el.getBoundingClientRect();
    // Check if the cursor's coordinates (x, y) are within the element's bounds.
    if (x > rect.left && x < rect.right && y > rect.top && y < rect.bottom) {
      hoveredElement = el;
    }
  });

  return hoveredElement;
}

// --- Eraser Logic ---
function eraseUnderPalm(landmarks) {
  // Define the landmarks that approximate the palm area
  const palmLandmarks = [
    landmarks[0], // Wrist
    landmarks[5], // Index finger MCP
    landmarks[9], // Middle finger MCP
    landmarks[17] // Pinky finger MCP
  ];

  // Find the bounding box of the palm landmarks
  const xCoords = palmLandmarks.map(p => (1 - p.x) * drawCanvas.width);
  const yCoords = palmLandmarks.map(p => p.y * drawCanvas.height);

  const minX = Math.min(...xCoords);
  const minY = Math.min(...yCoords);
  const maxX = Math.max(...xCoords);
  const maxY = Math.max(...yCoords);

  const width = maxX - minX;
  const height = maxY - minY;

  // Calculate the center and radius for a circular eraser
  const centerX = minX + width / 2;
  const centerY = minY + height / 2;
  // Base the radius on the larger dimension of the palm's bounding box for better coverage
  const radius = Math.max(width, height) / 1.5; // Use 1.5 for a slightly larger, more effective eraser

  // To make the erase permanent and part of the history, we draw with the background color
  // instead of using clearRect.
  drawCtx.fillStyle = backgroundColor; // Use the current background color
  drawCtx.beginPath();
  drawCtx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
  drawCtx.fill();
}

function onEraseStart() {
  saveState(); // Save the state right before the erasing action begins
}

// --- UI Boundary Check ---
function isOverUI(x, y) {
  const toolboxRect = document.getElementById('toolbox').getBoundingClientRect();
  const videoRect = document.getElementById('video').getBoundingClientRect();

  return (x > toolboxRect.left && x < toolboxRect.right && y > toolboxRect.top && y < toolboxRect.bottom) ||
         (x > videoRect.left && x < videoRect.right && y > videoRect.top && y < videoRect.bottom);
}

// --- History Management ---
function saveState() {
  // Don't save if canvas is too big to avoid memory issues
  if (drawCanvas.width * drawCanvas.height > 4000 * 4000) return;
  redoStack = []; // Clear redo stack whenever a new action is taken
  history.push(drawCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height));
  if (history.length > 30) { // Limit history size
    history.shift();
  }
}

function undo() {
  if (history.length > 1) {
    redoStack.push(history.pop());
    const lastState = history[history.length - 1];
    drawCtx.putImageData(lastState, 0, 0);
  }
}
window.undo = undo;

function redo() {
  if (redoStack.length > 0) {
    const nextState = redoStack.pop();
    history.push(nextState);
    drawCtx.putImageData(nextState, 0, 0);
  }
}
window.redo = redo;

// --- Cursor Drawing ---
function drawCursor(landmarks, gestureState, cooldownProgress) {
  const x = smoothX, y = smoothY; // Use the smoothed coordinates for drawing the cursor
  cursorCtx.beginPath();

  switch (gestureState) {
    case 'drawing':
      // A circle matching the brush color and size
      const radius = brushSize / 2;

      // --- Glow Effect ---
      // By setting a shadow with the same color as the fill, we create a glow.
      cursorCtx.shadowColor = brushColor;
      cursorCtx.shadowBlur = 15;

      cursorCtx.beginPath();
      cursorCtx.arc(x, y, Math.max(radius, 2), 0, 2 * Math.PI); // Use the actual brushSize for the cursor
      cursorCtx.fillStyle = brushColor;
      cursorCtx.fill();

      // Reset shadow properties to avoid affecting other cursor types
      cursorCtx.shadowBlur = 0;
      cursorCtx.shadowColor = 'transparent';
      break;
    case 'erasing':
      // A white circle with a black outline to represent the eraser
      cursorCtx.arc(x, y, 10, 0, 2 * Math.PI); // Eraser size is 20
      cursorCtx.fillStyle = 'white';
      cursorCtx.fill();
      cursorCtx.strokeStyle = 'black';
      cursorCtx.lineWidth = 2;
      cursorCtx.stroke();
      break;
    case 'pinching':
      // A ring to indicate a "click" or selection action
      cursorCtx.arc(x, y, 12, 0, 2 * Math.PI);
      cursorCtx.strokeStyle = '#007bff';
      cursorCtx.lineWidth = 4;
      cursorCtx.stroke();

      // Draw cooldown timer if it's active (progress < 1)
      if (cooldownProgress < 1) {
        cursorCtx.beginPath();
        cursorCtx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        cursorCtx.lineWidth = 5;
        // Draw a full circle arc for the background
        cursorCtx.arc(x, y, 18, 0, 2 * Math.PI);
        cursorCtx.stroke();
        // Draw the progress arc
        cursorCtx.beginPath();
        cursorCtx.strokeStyle = 'white';
        cursorCtx.arc(x, y, 18, -Math.PI / 2, (-Math.PI / 2) + (cooldownProgress * 2 * Math.PI));
        cursorCtx.stroke();
      }
      break;
    default: // 'idle' or 'stop'
      // A crosshair for navigation.
      cursorCtx.strokeStyle = 'white';
      cursorCtx.lineWidth = 2;
      const crosshairSize = 10; // Radius of the crosshair

      // Horizontal line
      cursorCtx.beginPath();
      cursorCtx.moveTo(x - crosshairSize, y);
      cursorCtx.lineTo(x + crosshairSize, y);
      cursorCtx.stroke();

      // Vertical line
      cursorCtx.beginPath();
      cursorCtx.moveTo(x, y - crosshairSize);
      cursorCtx.lineTo(x, y + crosshairSize);
      cursorCtx.stroke();
      break;
  }
}

const hands = new Hands({
  locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
});

hands.setOptions({
  maxNumHands: 1,
  modelComplexity: 0, // Use the faster 'lite' model
  minDetectionConfidence: 0.5, // Lower threshold for initial detection
  minTrackingConfidence: 0.9, // Lower threshold for tracking frame-to-frame
});

hands.onResults((results) => {
  cursorCtx.clearRect(0, 0, cursorCanvas.width, cursorCanvas.height);

  const now = Date.now();

  // Hide splash screen on first successful result
  if (splashScreen && !splashScreen.classList.contains('hidden')) {
    splashScreen.classList.add('hidden');
    // After the transition, set display to none to fully remove it
    setTimeout(() => { splashScreen.style.display = 'none'; }, 800);
  }

  if (results.multiHandLandmarks.length > 0) {
    const landmarks = results.multiHandLandmarks[0];
    const indexTip = landmarks[8];
    const rawX = (1 - indexTip.x) * cursorCanvas.width; // Raw X from MediaPipe
    const rawY = indexTip.y * cursorCanvas.height;     // Raw Y from MediaPipe

    // On the first frame after a hand is detected, snap the cursor directly to the position.
    if (isFirstFrame) {
      smoothX = rawX;
      smoothY = rawY;
      isFirstFrame = false;
    } else {
      // Apply smoothing: move the cursor a fraction of the way to the raw position.
      smoothX += (rawX - smoothX) * SMOOTHING_FACTOR;
      smoothY += (rawY - smoothY) * SMOOTHING_FACTOR;
    }

    const x = smoothX; // Use smoothed coordinates for all logic below
    const y = smoothY;

    // --- Gesture Logic ---
    const gestureDelay = now - lastGestureTime > GESTURE_COOLDOWN;
    let hoveredElement = handleToolboxInteraction(x, y);
    let gestureState = 'idle';

    // --- Gesture State Logic ---
    // This section determines the current action based on the hand gesture.
    // It toggles the 'drawing' and 'erasing' states.
    let cooldownProgress = (now - lastGestureTime) / GESTURE_COOLDOWN;

    // Default to idle state unless a specific gesture is detected
    window.appState.isDrawing = false;
    window.appState.isErasing = false;

    if (isPinching(landmarks)) {
      gestureState = 'pinching';
      // Only allow a click if the cooldown is over
      if (gestureDelay && hoveredElement) {
        window.appState.isDrawing = false; window.appState.isErasing = false; // Stop drawing when clicking UI
        hoveredElement.click();
        // Reset cooldown timer and last gesture time
        cooldownProgress = 0;
        lastGestureTime = now;
      }
    } else if (!window.appState.isPausedByVoice) {
      // Only process drawing/erasing gestures if not paused by a voice command.
      if (isIndexFingerUp(landmarks)) {
        window.appState.isDrawing = true; window.appState.isErasing = false;
      } else if (isOpenPalm(landmarks) && !isIndexFingerUp(landmarks)) {
        gestureState = 'erasing';
        // If cooldown is over, perform a single "stamp" erase under the palm.
        if (gestureDelay && !isOverUI(x, y)) {
          saveState(); // Save state before erasing for undo functionality.
          eraseUnderPalm(landmarks);
          lastGestureTime = now; // Reset cooldown timer.
        }
      } else if (isIndexAndMiddleUp(landmarks)) { // "Stop" gesture
        // This is the explicit "stop" gesture.
        window.appState.isDrawing = false; window.appState.isErasing = false;
      }
    }

    // --- Drawing/Erasing Logic ---
    // This block now runs if we are in drawing or erasing mode.
    const isDrawingOrErasing = (window.appState.isDrawing || window.appState.isErasing);

    if (isDrawingOrErasing && !isOverUI(x, y)) {
      // If this is the START of a new stroke (drawing or erasing)
      if (!isDrawingStroke) {
        isDrawingStroke = true;
        saveState(); // Save canvas state before starting a new stroke
        drawCtx.beginPath();
        drawCtx.moveTo(x, y); // Move to the starting point without drawing a line
      } else {
        // For subsequent points in the stroke, draw a smooth curve
        // Set brush properties for the current stroke
        drawCtx.strokeStyle = window.appState.isErasing ? backgroundColor : brushColor;
        drawCtx.lineWidth = window.appState.isErasing ? 20 : brushSize;
        drawCtx.lineCap = "round";

        // --- Smoothing Logic ---
        // Draw a quadratic curve to the midpoint between the previous and current points.
        // This creates a much smoother line, especially during fast movements.
        const midX = (prevX + x) / 2;
        const midY = (prevY + y) / 2;
        drawCtx.quadraticCurveTo(prevX, prevY, midX, midY);
        drawCtx.stroke();
      }

      // Update previous coordinates for the next segment of the curve
      prevX = x;
      prevY = y;
    }

    // If we are not drawing/erasing (or are over the UI), end the current stroke.
    if (!isDrawingOrErasing || isOverUI(x, y)) {
      isDrawingStroke = false;
    }

    // --- Cursor State Logic ---
    // This determines what the cursor should look like based on the current state.
    if (window.appState.isErasing) {
      gestureState = 'erasing';
    } else if (window.appState.isDrawing) {
      gestureState = 'drawing';
    }

    drawCursor(landmarks, gestureState, cooldownProgress); // Pass cooldown progress to the cursor
  } else {
    // If hand is lost, ensure we are not in a drawing stroke.
    isDrawingStroke = false;
    isFirstFrame = true; // Reset for when the hand is detected again
  }
});

const camera = new Camera(video, {
  onFrame: async () => {
    await hands.send({ image: video });
  },
  width: 640,
  height: 480,
});
camera.start();

window.clearCanvas(); // Initialize canvas with a white background and save initial state
