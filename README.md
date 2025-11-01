# ✋ Touchless Illustrator
> **Hands-free Digital Drawing using AI, Gestures, and Voice Commands**

---

## 🧠 Overview
**Touchless Illustrator** is an AI-based web application that enables users to draw digitally **without touching any device**.  
It uses **MediaPipe Hands** for gesture recognition and **Speech Recognition API** for voice commands.  
The goal is to promote **hygienic**, **accessible**, and **innovative** interaction in digital art and education.

---

## 🚀 Features
- 🎨 Draw, erase, and move the cursor using **hand gestures**
- 🗣 Control tools with **voice commands**
- 💾 Undo, redo, clear, and save drawings
- ♿ Suitable for **differently-abled** users and **touchless classrooms**

---

## 🧩 System Architecture
User Input (Gesture + Voice)
│
▼
Input Capture (Camera + Mic)
│
▼
Processing & Detection Layer
(MediaPipe Hands + Speech API)
│
▼
Command Interpretation
(Gesture/Voice → Drawing Action)
│
▼
Canvas Rendering Layer
(Draw, Erase, Save, Undo, etc.)


---

## ✋ Gesture Controls
| Gesture | Action |
|----------|---------|
| **Pinch (index + thumb)** | Select tool / air-click |
| **Open palm** | Erase |
| **Move index finger** | Cursor movement |
| **Two-finger hold** | Laser pointer |

---

## 🎙 Voice Commands
| Command | Function |
|----------|-----------|
| “Start voice” / “Stop voice” | Enable or disable voice control |
| “Change color to red” | Change brush color |
| “Brush medium / large” | Adjust brush size |
| “Undo”, “Redo”, “Clear canvas” | Editing actions |
| “Save drawing” | Export as PNG |
| “Help me” / “Close help” | Toggle user guide |

---

## ⚙️ Tech Stack
- **HTML5 / CSS3 / JavaScript**
- **MediaPipe Hands** (`@mediapipe/hands`)
- **Web Speech API**
- **Camera Utils** (`@mediapipe/camera_utils`)
- **Canvas API**

---

