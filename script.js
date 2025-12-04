const video = document.getElementById("video");
const drawCanvas = document.getElementById("draw-canvas");
const splashScreen = document.getElementById("splash-screen");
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
const eraserSizeBtns = document.querySelectorAll(".eraser-size-btn");

// Undo/Redo History
let history = [];
let redoStack = [];

function resizeCanvases() {
  // Save the current drawing
  const imageData = drawCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);

  // Get new dimensions
  const width = window.innerWidth;
  const height = window.innerHeight;

  // Resize all canvases
  drawCanvas.width = cursorCanvas.width = width;
  drawCanvas.height = cursorCanvas.height = height;

  // Restore the drawing onto the resized canvas
  drawCtx.putImageData(imageData, 0, 0);
}

window.addEventListener('resize', resizeCanvases);
resizeCanvases(); // Initial sizing

let backgroundColor = 'white'; 
window.clearCanvas = function() {
  drawCtx.fillStyle = backgroundColor;
  drawCtx.fillRect(0, 0, drawCanvas.width, drawCanvas.height);
}

let isDrawingStroke = false; // Tracks if we are currently in a drawing stroke
let prevX = 0, prevY = 0;

let smoothX = 0, smoothY = 0;
const SMOOTHING_FACTOR = 0.4; 
let isFirstFrame = true;

let brushSize = 5;
let eraserSize = 20; // Default eraser size
const colors = ["black", "red", "green", "blue", "yellow", "purple", "orange"];
let colorIndex = 0;
let brushColor = colors[colorIndex];
window.availableColors = colors; // Expose available colors for voice commands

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
  window.appState.isErasing = false; // Switch to drawing mode when color changes

  //update ui active state
  const currentActive = document.querySelector(".color-swatch.active");
  if (currentActive) currentActive.classList.remove("active");

  // Find and activate the new toolbar option for the selected color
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

const brushSizeMap = {
  'small': 5,
  'medium': 15,
  'large': 30
};

function changeBrushSize(size) {
  const newSize = brushSizeMap[size.toLowerCase()];
  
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

const eraserSizeMap = {
  'small': 15,
  'medium': 30,
  'large': 50
};

function changeEraserSize(size) {
  const newSize = eraserSizeMap[size.toLowerCase()];
  
  if (!newSize) {
    console.warn(`Unknown eraser size: ${size}`);
    return;
  }

  eraserSize = newSize;
}
window.changeEraserSize = changeEraserSize; // Expose for voice commands and button clicks

brushSizeBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const sizeValue = parseInt(btn.dataset.size);
    const sizeName = Object.keys(brushSizeMap).find(key => brushSizeMap[key] === sizeValue);
    if (sizeName) changeBrushSize(sizeName);
  });
});
// Set initial active brush size button
document.querySelector(`.brush-size-btn[data-size="${brushSize}"]`).classList.add("active");

eraserSizeBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const sizeValue = parseInt(btn.dataset.size);
    const sizeName = Object.keys(eraserSizeMap).find(key => eraserSizeMap[key] === sizeValue);
    if (sizeName) {
      changeEraserSize(sizeName);
      // No active state for eraser buttons to keep UI simple, but you could add it here.
    }
  });
});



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

// New Gesture Detection Helpers

function isFingerUp(landmarks, fingerTipIndex) {
  return landmarks[fingerTipIndex].y < landmarks[fingerTipIndex - 2].y;
}

function isIndexFingerUp(landmarks) {
  // ONLY the index finger is up. The thumb position is ignored for flexibility.
  return isFingerUp(landmarks, 8) && !isFingerUp(landmarks, 12) && !isFingerUp(landmarks, 16) && !isFingerUp(landmarks, 20);
}

function isIndexAndMiddleUp(landmarks) {
  // ONLY index and middle fingers are up.
  return isFingerUp(landmarks, 8) && isFingerUp(landmarks, 12) && !isFingerUp(landmarks, 16) && !isFingerUp(landmarks, 20) && !isFingerUp(landmarks, 4); // Thumb check can be added for strictness
}

function isOpenPalm(landmarks) {
  // All 4 main fingers are up
  return isFingerUp(landmarks, 8) && isFingerUp(landmarks, 12) && isFingerUp(landmarks, 16) && isFingerUp(landmarks, 20) && !isPinching(landmarks);
}

function isPinching(landmarks) {
  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];
  const distance = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
  const areOtherFingersDown = !isFingerUp(landmarks, 12) && !isFingerUp(landmarks, 16) && !isFingerUp(landmarks, 20);
  return distance < 0.05 && areOtherFingersDown;
}

// Toolbox Interaction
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

// Eraser Logic
function eraseAtPoint(x, y) {
  // To make the erase permanent and part of the history, we draw with the background color
  drawCtx.fillStyle = backgroundColor; // Use the current background color
  drawCtx.beginPath();
  // Erase a cicle at the specified point 
  const radius = eraserSize / 2; // size of eraser
  drawCtx.arc(x, y, radius, 0, 2 * Math.PI);
  drawCtx.fill();
}

// UI Boundary Check
function isOverUI(x, y) {
  const toolboxRect = document.getElementById('toolbox').getBoundingClientRect(); 
  const videoRect = document.getElementById('video').getBoundingClientRect(); 

  return (x > toolboxRect.left && x < toolboxRect.right && y > toolboxRect.top && y < toolboxRect.bottom) ||
         (x > videoRect.left && x < videoRect.right && y > videoRect.top && y < videoRect.bottom); // Avoid drawing over video feed
}

// History Management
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
  // This function reverts the last drawing stroke.
  if (history.length > 1) {
    redoStack.push(history.pop()); // Move the current state to the redo stack
    const lastState = history[history.length - 1]; // Get the previous state
    drawCtx.putImageData(lastState, 0, 0); // Draw the previous state
  }
}
window.undo = undo;

function eraseLastStroke() {
    // The "erase" voice command will perform a single undo
    undo();
}
window.eraseLastStroke = eraseLastStroke;

function redo() {
  if (redoStack.length > 0) {
    const nextState = redoStack.pop(); // Get the state to restore from the redo stack
    history.push(nextState); // Add it back to the history
    drawCtx.putImageData(nextState, 0, 0); // Draw the restored state
  }
}
window.redo = redo;

// Cursor Drawing
function drawCursor(landmarks, gestureState, cooldownProgress) {
  const x = smoothX, y = smoothY; // the coordinates to draw the cursor at a specific position
  cursorCtx.beginPath();

  switch (gestureState) {
    case 'drawing':
      // A circle matching the brush color and size
      const radius = brushSize / 2;

      // By setting a shadow with the same color as the fill
      cursorCtx.shadowColor = brushColor;
      cursorCtx.shadowBlur = 15;

      cursorCtx.beginPath();
      cursorCtx.arc(x, y, Math.max(radius, 2), 0, 2 * Math.PI); // actual brushSize for the cursor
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
    default: 
      // A crosshair for navigation.
      cursorCtx.strokeStyle = 'black';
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

// MediaPipe Hands Setup
const hands = new Hands({
  locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
});

hands.setOptions({
  maxNumHands: 1,
  modelComplexity: 1, // Used the more accurate model for better detection
  minDetectionConfidence: 0.5, // Lower threshold for initial detection
  minTrackingConfidence: 0.7, // Lowered to better maintain tracking during fast movements.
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

  // If hand landmarks are detected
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
      //smoothing to cursor movement
      smoothX += (rawX - smoothX) * SMOOTHING_FACTOR;
      smoothY += (rawY - smoothY) * SMOOTHING_FACTOR;
    }

    const x = smoothX; //smoothed coordinates for all logic below
    const y = smoothY;

    //Gesture Logic
    const gestureDelay = now - lastGestureTime > GESTURE_COOLDOWN;
    let hoveredElement = handleToolboxInteraction(x, y);
    let gestureState = 'idle';

    //Determine mode based on gestures and voice state
    let intendedDrawing = false;
    let intendedErasing = false;
    let intendedPinching = false;
    let intendedStop = false;

    if (!window.appState.isPausedByVoice) {
        if (isPinching(landmarks)) {
            intendedPinching = true;
        } else if (isIndexFingerUp(landmarks)) {
            intendedDrawing = true;
        } else if (isOpenPalm(landmarks) && !isIndexFingerUp(landmarks)) {
            intendedErasing = true;
        } else if (isIndexAndMiddleUp(landmarks)) {
            intendedStop = true;
        }
    }

    // If pinching, higher priority over other gestures
    if (intendedPinching) {
        window.appState.isDrawing = false;
        window.appState.isErasing = false;
        if (gestureDelay && hoveredElement) {
            hoveredElement.click();
            lastGestureTime = now;
        }
    } else if (intendedStop) {
        window.appState.isDrawing = false;
        window.appState.isErasing = false;
    } else if (intendedDrawing) {
        window.appState.isDrawing = true;
        window.appState.isErasing = false;
    } else if (intendedErasing) {
        window.appState.isDrawing = false;
        window.appState.isErasing = true; // Start erasing mode 
    } else { 
        // If no specific gesture,stop drawing/erasing
        window.appState.isDrawing = false;
        window.appState.isErasing = false;
    }

    // Drawing/Erasing Logic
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
        
        // Set brush properties for the current stroke
        drawCtx.strokeStyle = window.appState.isErasing ? backgroundColor : brushColor;
        drawCtx.lineWidth = window.appState.isErasing ? eraserSize : brushSize;
        drawCtx.lineCap = "round";

        // Draw line to the current point
        drawCtx.lineTo(x, y);
        drawCtx.stroke();
      }

      // Update previous coordinates for the next segment of the curve
      prevX = x;
      prevY = y;
    }

    // If we are not drawing/erasing end the current stroke.
    if (!isDrawingOrErasing || isOverUI(x, y)) {
      isDrawingStroke = false;
    }

    // Cursor State Logic
    if (intendedPinching) gestureState = 'pinching';
    else if (window.appState.isDrawing) gestureState = 'drawing';
    else if (window.appState.isErasing) gestureState = 'erasing';

    drawCursor(landmarks, gestureState, cooldownProgress); // Pass cooldown progress to the cursor
  } else {
    // If hand is lost,we are not in a drawing stroke.
    isDrawingStroke = false;
    isFirstFrame = true; // Reset for when the hand is detected again
  }
});

// Camera Setup 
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
