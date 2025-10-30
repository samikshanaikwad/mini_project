document.addEventListener('DOMContentLoaded', () => {
    const voiceStatus = document.getElementById("voice-status");
    let isVoiceEnabled = false; // Start with voice commands disabled
    let recognition;
    let statusTimeout;
    let shouldRestart = true; // Controls whether to restart recognition on 'end'
    // --- Voice Command Setup ---
    function setupVoiceCommands() {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            voiceStatus.textContent = "Voice recognition not supported.";
            return;
        }

        recognition = new SpeechRecognition();
        recognition.continuous = true; // Keep listening
        recognition.interimResults = false;
        recognition.lang = 'en-IN'; // Set to Indian English

        recognition.onstart = () => {
            if (!isVoiceEnabled) {
                voiceStatus.textContent = 'Say "start voice" to begin.';
            } else {
                voiceStatus.textContent = "Listening for commands...";
            }
        };

        const updateStatus = (message, isTemporary = false) => {
            clearTimeout(statusTimeout);
            voiceStatus.textContent = message;
            if (isTemporary) {
                statusTimeout = setTimeout(() => {
                    voiceStatus.textContent = isVoiceEnabled ? "Listening for commands..." : 'Say "start voice" to begin.';
                }, 2500);
            }
        };

        const commands = [
            { keywords: ["stop voice"], action: () => {
                isVoiceEnabled = false;
                updateStatus('Voice commands disabled.');
                window.appState.isPausedByVoice = false; // Also unpause gesture drawing
            } },
            { keywords: ["stop", "stop drawing"], action: () => {
                window.appState.isDrawing = false;
                window.appState.isErasing = false;
                window.appState.isPausedByVoice = true; // Pause gesture detection
                // If laser mode was active, turn it off and clear its canvas
                if (window.appState.isLaserPointer) {
                    window.appState.isLaserPointer = false;
                    if (window.laserCtx && window.laserCanvas) window.laserCtx.clearRect(0, 0, window.laserCanvas.width, window.laserCanvas.height);
                }

            } },
            { keywords: ["draw", "start drawing"], action: () => {
                window.appState.isDrawing = true;
                window.appState.isErasing = false;
                window.appState.isPausedByVoice = false; // Unpause gesture detection
            } },
            { keywords: ["erase"], action: () => {
                // This command will now function like an "undo" for the last stroke.
                // If laser mode was active, turn it off and clear its canvas
                if (window.appState.isLaserPointer) {
                    window.appState.isLaserPointer = false;
                    if (window.laserCtx && window.laserCanvas) window.laserCtx.clearRect(0, 0, window.laserCanvas.width, window.laserCanvas.height);
                }

                if (window.eraseLastStroke) window.eraseLastStroke();
                updateStatus('Erased last stroke.', true);
            } },
            { keywords: ["clear"], action: () => window.clearCanvas && window.clearCanvas() },
            { keywords: ["redo", "reapply", "forward", "go forward"], action: () => window.redo && window.redo() },
            { keywords: ["undo", "revert", "back", "go back"], action: () => window.undo && window.undo() },
            { keywords: ["small"], action: () => window.changeBrushSize && window.changeBrushSize('small') },
            { keywords: ["medium"], action: () => window.changeBrushSize && window.changeBrushSize('medium') },
            { keywords: ["large"], action: () => window.changeBrushSize && window.changeBrushSize('large') },
            { keywords: ["save"], action: () => window.saveDrawing && window.saveDrawing() },
        ];
        // Add a new command for laser pointer mode
        commands.push({ keywords: ["laser mode", "pointer mode"], action: () => {
            window.appState.isLaserPointer = !window.appState.isLaserPointer;
            window.appState.isDrawing = false; // Turn off other modes
            window.appState.isErasing = false;
            // Clear laser canvas if turning off
            if (!window.appState.isLaserPointer && window.laserCtx && window.laserCanvas) window.laserCtx.clearRect(0, 0, window.laserCanvas.width, window.laserCanvas.height);
            updateStatus(`Laser mode ${window.appState.isLaserPointer ? 'enabled' : 'disabled'}.`, true);
        } });

        recognition.onresult = (event) => {
            const last = event.results.length - 1;
            const command = event.results[last][0].transcript.trim().toLowerCase();

            if (!isVoiceEnabled) {
                if (command.includes("start voice")) {
                    isVoiceEnabled = true;
                    updateStatus("Voice commands enabled!", true);
                }
                return; // Ignore other commands until enabled
            }

            // --- Process commands only if voice is enabled ---
            updateStatus(`Heard: "${command}"`, true);

            // Find and execute the first matching command
            for (const cmd of commands) {
                // Use a regex with word boundaries (\b) to match whole words only.
                // This prevents "back" in "background" from triggering "undo".
                const match = cmd.keywords.some(keyword => new RegExp(`\\b${keyword}\\b`).test(command));
                if (match) {
                    cmd.action();
                    return; // Exit after finding a command
                }
            }

            // Check for background color command first to avoid conflict with brush color
            if ((command.includes("background") || command.includes("canvas")) && window.changeBackgroundColor) {
                const foundColor = window.availableColors.find(color => command.includes(color));
                if (foundColor) {
                    window.changeBackgroundColor(foundColor);
                    updateStatus(`Background set to ${foundColor}.`, true);
                    return; // Command handled, exit.
                }
            }

            // Check for laser color command
            if (command.includes("laser color") && window.changeLaserColor) {
                const foundColor = window.availableColors.find(color => command.includes(color));
                if (foundColor) {
                    window.changeLaserColor(foundColor);
                    updateStatus(`Laser color set to ${foundColor}.`, true);
                    return; // Command handled, exit.
                }
            }

            // Check for eraser size command
            if (command.includes("eraser") && window.changeEraserSize) {
                const sizes = ['small', 'medium', 'large'];
                const foundSize = sizes.find(size => command.includes(size));
                if (foundSize) {
                    window.changeEraserSize(foundSize);
                    updateStatus(`Eraser size set to ${foundSize}.`, true);
                    return; // Command handled
                }
            }

            // If no other command matched, check for a brush color change
            const foundColor = window.availableColors.find(color => command.includes(color));
            if (foundColor && window.changeBrushColor) {
                window.changeBrushColor(foundColor);
                updateStatus(`Brush color set to ${foundColor}.`, true);
                return; // Command handled, exit.
            }
        };

        recognition.onerror = (event) => {
            // For 'not-allowed' or 'service-not-allowed', the browser has blocked recognition. Stop trying.
            if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
                shouldRestart = false;
                updateStatus("Voice recognition disabled by browser.");
            } else {
                updateStatus(`Error: ${event.error}`, true);
            }
        };

        recognition.onend = () => {
            if (shouldRestart) {
                recognition.start(); // Only restart if not intentionally stopped or errored out
            }
        };

        recognition.start();
    }

    setupVoiceCommands(); // Start listening for voice commands
});