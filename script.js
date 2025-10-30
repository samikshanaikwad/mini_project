const video = document.getElementById("video");
const drawCanvas = document.getElementById("draw-canvas");
const splashScreen = document.getElementById("splash-screen");
// Create a global state object for cross-script communication, including new laser mode
window.appState = { isDrawing: false, isErasing: false, isPausedByVoice: false, isLaserPointer: false };

const drawCtx = drawCanvas.getContext("2d");
const cursorCanvas = document.getElementById("cursor-canvas");
const cursorCtx = cursorCanvas.getContext("2d");
const laserCanvas = document.getElementById("laser-canvas"); // New laser canvas
const laserCtx = laserCanvas.getContext("2d"); // New laser context
const colorPalette = document.getElementById("color-palette");
const undoBtn = document.getElementById("undo-btn");
const redoBtn = document.getElementById("redo-btn");
const clearBtn = document.getElementById("clear-btn");
const saveBtn = document.getElementById("save-btn");
const brushSizeBtns = document.querySelectorAll(".brush-size-btn");

// --- Undo/Redo History ---
let history = [];
let redoStack = [];

function resizeCanvases() {
  // Save the current drawing
  const imageData = drawCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);

  // Get new dimensions
  const width = window.innerWidth;
  const height = window.innerHeight;

  // Resize all canvases
  drawCanvas.width = cursorCanvas.width = laserCanvas.width = width;
  drawCanvas.height = cursorCanvas.height = laserCanvas.height = height;

  // Restore the drawing onto the resized canvas
  drawCtx.putImageData(imageData, 0, 0);
}

window.addEventListener('resize', resizeCanvases);
resizeCanvases(); // Initial sizing

let backgroundColor = 'white'; // Define a variable for the background color
window.clearCanvas = function() {
  drawCtx.fillStyle = backgroundColor;
  drawCtx.fillRect(0, 0, drawCanvas.width, drawCanvas.height);
}

let isDrawingStroke = false; // Tracks if a continuous line is being drawn
let prevX = 0, prevY = 0;

// --- Laser Pointer Variables ---
let isLaserPointing = false; // Tracks if a continuous laser line is being drawn
let prevLaserX = 0, prevLaserY = 0;

// --- Cursor Smoothing ---
let smoothX = 0, smoothY = 0;
const SMOOTHING_FACTOR = 0.4; // Higher value reduces lag for faster movements, making it more responsive.
let isFirstFrame = true;

let brushSize = 5;
let eraserSize = 20; // Default eraser size
const colors = ["black", "red", "green", "blue", "yellow", "purple", "orange"];
let colorIndex = 0;
let brushColor = colors[colorIndex];
window.availableColors = colors; // Expose colors for voice commands
let laserColor = 'red'; // Default color for the laser pointer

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

function changeLaserColor(newColor) {
  if (!colors.includes(newColor)) {
    console.warn(`Laser color "${newColor}" is not available.`);
    return;
  }
  laserColor = newColor;
  // The voice command will provide user feedback.
}
window.changeLaserColor = changeLaserColor; // Expose for voice commands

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

function changeEraserSize(size) {
  const sizeMap = {
    'small': 15,
    'medium': 30,
    'large': 50
  };

  const newSize = sizeMap[size.toLowerCase()];

  if (!newSize) {
    console.warn(`Unknown eraser size: ${size}`);
    return;
  }

  eraserSize = newSize;
}
window.changeEraserSize = changeEraserSize; // Expose for voice commands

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

function eraseLastStroke() {
    // This is essentially an undo, but we give it a specific name for the voice command
    undo();
}
window.eraseLastStroke = eraseLastStroke;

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
      // A white circle representing the eraser, using the dynamic size
      cursorCtx.arc(x, y, eraserSize / 2, 0, 2 * Math.PI);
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
  modelComplexity: 1, // Use the more accurate 'full' model
  minDetectionConfidence: 0.5, // Lower threshold for initial detection
  minTrackingConfidence: 0.7, // Lowered to better maintain tracking during fast movements.
});

hands.onResults((results) => {
  // --- Fading effect for the laser canvas (always apply) ---
  // This draws a semi-transparent rectangle using 'destination-out' to gradually clear pixels.
  const FADE_ALPHA = 0.03; // Adjust this value (0.01 - 0.1) for faster/slower fading, slightly slower for better visibility
  laserCtx.globalCompositeOperation = 'destination-out';
  laserCtx.fillStyle = `rgba(255, 255, 255, ${FADE_ALPHA})`; // Draw a semi-transparent white over everything
  laserCtx.fillRect(0, 0, laserCanvas.width, laserCanvas.height);
  laserCtx.globalCompositeOperation = 'source-over'; // Reset to default for drawing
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

    // --- Determine intended mode based on gestures ---
    let intendedDrawing = false;
    let intendedErasing = false;
    let intendedLaser = false;
    let intendedPinching = false;
    let intendedStop = false;

    if (!window.appState.isPausedByVoice) {
        if (isPinching(landmarks)) {
            intendedPinching = true;
        } else if (isIndexFingerUp(landmarks)) {
            // If laser mode is globally enabled, this gesture means laser
            if (window.appState.isLaserPointer) {
                intendedLaser = true;
            } else { // Otherwise, it means drawing
                intendedDrawing = true;
            }
        } else if (isOpenPalm(landmarks) && !isIndexFingerUp(landmarks)) {
            intendedErasing = true;
        } else if (isIndexAndMiddleUp(landmarks)) {
            intendedStop = true;
        }
    }

    // --- Apply intended mode and handle transitions ---
    // If pinching, it overrides everything else for UI interaction
    if (intendedPinching) {
        window.appState.isDrawing = false;
        window.appState.isErasing = false;
        window.appState.isLaserPointer = false; // Pinching always turns off laser
        if (gestureDelay && hoveredElement) {
            hoveredElement.click();
            lastGestureTime = now;
        }
    } else if (intendedStop) {
        window.appState.isDrawing = false;
        window.appState.isErasing = false;
        window.appState.isLaserPointer = false; // Stop gesture turns off laser
    } else if (intendedLaser) {
        // Only activate laser drawing if appState.isLaserPointer is true (from voice command)
        if (window.appState.isLaserPointer) {
            window.appState.isDrawing = false;
            window.appState.isErasing = false;
            // Laser drawing logic
            if (!isOverUI(x, y)) {
                if (!isLaserPointing) {
                    isLaserPointing = true;
                    prevLaserX = x;
                    prevLaserY = y;
                } else {
                    laserCtx.strokeStyle = laserColor;
                    laserCtx.lineWidth = 12; // Further increased laser width for better visibility
                    laserCtx.lineCap = "round";
                    laserCtx.beginPath();
                    laserCtx.moveTo(prevLaserX, prevLaserY);
                    laserCtx.lineTo(x, y);
                    laserCtx.stroke();
                    prevLaserX = x;
                    prevLaserY = y;
                }
            } else {
                isLaserPointing = false; // Stop laser drawing if over UI
            }
        } else { // If intendedLaser but appState.isLaserPointer is false, it's just an idle index finger
            isLaserPointing = false;
        }
    } else if (intendedDrawing) {
        // If laser mode was active, clear its canvas before switching to drawing
        if (window.appState.isLaserPointer && laserCtx) {
            laserCtx.clearRect(0, 0, laserCanvas.width, laserCanvas.height);
        }
        window.appState.isLaserPointer = false; // Turn off laser mode
        window.appState.isDrawing = true;
        window.appState.isErasing = false;
    } else if (intendedErasing) {
        // If laser mode was active, clear its canvas before switching to erasing
        if (window.appState.isLaserPointer && laserCtx) {
            laserCtx.clearRect(0, 0, laserCanvas.width, laserCanvas.height);
        }
        window.appState.isLaserPointer = false; // Turn off laser mode
        window.appState.isDrawing = false;
        window.appState.isErasing = true;
        if (gestureDelay && !isOverUI(x, y)) {
            saveState();
            eraseUnderPalm(landmarks);
            lastGestureTime = now;
        }
    } else { // No specific gesture detected, or paused by voice
        // If no specific gesture, and not in laser mode, stop drawing/erasing
        if (!window.appState.isLaserPointer) {
            window.appState.isDrawing = false;
            window.appState.isErasing = false;
        }
        isLaserPointing = false; // Stop laser drawing if no laser gesture
    }

    // --- Drawing/Erasing Logic (permanent strokes) ---
    let cooldownProgress = (now - lastGestureTime) / GESTURE_COOLDOWN;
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
        drawCtx.lineWidth = window.appState.isErasing ? eraserSize : brushSize;
        drawCtx.lineCap = "round";

        // Draw a line directly to the new smoothed point.
        // This provides a more direct and accurate representation of the cursor's path.
        drawCtx.lineTo(x, y);
        drawCtx.stroke();
      }

      // Update previous coordinates for the next segment of the curve
      prevX = x;
      prevY = y;
    }

    // If we are not drawing/erasing (or are over the UI, or in laser mode), end the current stroke.
    if (!isDrawingOrErasing || isOverUI(x, y) || window.appState.isLaserPointer) {
      isDrawingStroke = false;
    }

    // --- Cursor State Logic ---
    if (intendedPinching) gestureState = 'pinching';
    else if (window.appState.isDrawing) gestureState = 'drawing';
    else if (window.appState.isErasing) gestureState = 'erasing';
    else if (window.appState.isLaserPointer) gestureState = 'laserPointer'; // This will be true if voice command enabled it

    drawCursor(landmarks, gestureState, cooldownProgress); // Pass cooldown progress to the cursor
  } else {
    // If hand is lost, ensure we are not in a drawing stroke.
    isDrawingStroke = false;
    isLaserPointing = false; // Stop laser pointing if hand is lost
    isFirstFrame = true; // Reset for when the hand is detected again
    // Clear laser canvas if hand is lost
    if (laserCtx) {
        laserCtx.clearRect(0, 0, laserCanvas.width, laserCanvas.height);
    }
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

drawCtx.fillStyle = backgroundColor;
drawCtx.fillRect(0, 0, drawCanvas.width, drawCanvas.height);
saveState(); // Save the initial blank state
// Expose laserCtx and laserCanvas globally for voice.js to clear
window.laserCtx = laserCtx;
window.laserCanvas = laserCanvas;
