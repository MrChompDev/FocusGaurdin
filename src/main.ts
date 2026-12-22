import './index.css'

// ============================================================
// FOCUS GUARDIAN - SOLO STUDY COACH
// PRD v1.0 - Cosmo Hacks 2026
// ============================================================

// --- Configuration ---
const CONFIG = {
  graceMs: 1500,
  sessionDurationMs: 25 * 60 * 1000,
  shortBreakMs: 5 * 60 * 1000,
  longBreakMs: 15 * 60 * 1000,
  sessionsUntilLongBreak: 4,
  ambienceDefault: 'rain',
  voiceEnabled: true,
} as const

// --- State ---
type SessionStatus = 'idle' | 'focusing' | 'distracted' | 'paused' | 'ended'
type Note = { at: number; text: string }

interface Session {
  id: string
  startedAt: string
  endedAt?: string
  focusSeconds: number
  distractionCount: number
  longestStreakSec: number
  ambience: string
  notes: Note[]
}

interface AmbientAudioState {
  audioContext: AudioContext
  node?: AudioBufferSourceNode
  oscillator1?: OscillatorNode
  oscillator2?: OscillatorNode
}

interface AppState {
  status: SessionStatus
  session: Session | null
  timerInterval: ReturnType<typeof setInterval> | null
  remainingMs: number
  distractionCount: number
  currentStreakSec: number
  longestStreakSec: number
  lastGlanceMs: number
  ambientAudio: AmbientAudioState | null
  recognition: any
}

// Initialize state
const state: AppState = {
  status: 'idle',
  session: null,
  timerInterval: null,
  remainingMs: 25 * 60 * 1000,
  distractionCount: 0,
  currentStreakSec: 0,
  longestStreakSec: 0,
  lastGlanceMs: 0,
  ambientAudio: null,
  recognition: null,
}

// DOM Elements (will be populated after DOMContentLoaded)
interface Elements {
  startScreen: HTMLElement | null
  focusScreen: HTMLElement | null
  reportScreen: HTMLElement | null
  timerDisplay: HTMLElement | null
  progressBar: HTMLElement | null
  auraCanvas: HTMLCanvasElement | null
  ambienceSelect: HTMLSelectElement | null
  voiceToggle: HTMLInputElement | null
  startBtn: HTMLButtonElement | null
  pauseBtn: HTMLButtonElement | null
  reportCard: HTMLElement | null
  focusPercent: HTMLElement | null
  distractionCountEl: HTMLElement | null
  longestStreakEl: HTMLElement | null
  notesList: HTMLElement | null
}

const elements: Elements = {
  startScreen: null,
  focusScreen: null,
  reportScreen: null,
  timerDisplay: null,
  progressBar: null,
  auraCanvas: null,
  ambienceSelect: null,
  voiceToggle: null,
  startBtn: null,
  pauseBtn: null,
  reportCard: null,
  focusPercent: null,
  distractionCountEl: null,
  longestStreakEl: null,
  notesList: null,
}

// --- MediaPipe FaceMesh ---
let faceMesh: any = null
let videoElement: HTMLVideoElement | null = null
let auraCanvasCtx: CanvasRenderingContext2D | null = null
let animationFrameId: number | null = null

// ============================================================
// APP INITIALIZATION
// ============================================================

document.addEventListener('DOMContentLoaded', async () => {
  // Cache DOM elements
  elements.startScreen = document.getElementById('start-screen')!
  elements.focusScreen = document.getElementById('focus-screen')!
  elements.reportScreen = document.getElementById('report-screen')!
  elements.timerDisplay = document.getElementById('timer-display')!
  elements.progressBar = document.getElementById('progress-bar')!
  elements.auraCanvas = document.getElementById('aura-canvas') as HTMLCanvasElement
  elements.ambienceSelect = document.getElementById('ambience-select') as HTMLSelectElement
  elements.voiceToggle = document.getElementById('voice-toggle') as HTMLInputElement
  elements.startBtn = document.getElementById('start-btn') as HTMLButtonElement
  elements.pauseBtn = document.getElementById('pause-btn') as HTMLButtonElement
  elements.reportCard = document.getElementById('report-card')!
  elements.focusPercent = document.getElementById('focus-percent') as HTMLElement
  elements.distractionCountEl = document.getElementById('distraction-count') as HTMLElement
  elements.longestStreakEl = document.getElementById('longest-streak') as HTMLElement
  elements.notesList = document.getElementById('notes-list') as HTMLElement

  // Initialize MediaPipe FaceMesh
  await initFaceMesh()

  // Set up event listeners
  if (elements.startBtn) {
    elements.startBtn.addEventListener('click', startSession)
  }
  if (elements.pauseBtn) {
    elements.pauseBtn.addEventListener('click', togglePause)
  }
  if (elements.ambienceSelect) {
    elements.ambienceSelect.addEventListener('change', changeAmbience)
  }
  if (elements.voiceToggle) {
    elements.voiceToggle.addEventListener('change', toggleVoice)
  }

  // Load saved state from localStorage
  loadSessionState()

  // Hide start screen, show focus screen after brief delay
  setTimeout(() => {
    if (elements.startScreen) elements.startScreen.classList.add('hidden')
    if (elements.focusScreen) elements.focusScreen.classList.remove('hidden')
  }, 1000)
})

// ============================================================
// FACE MESH INITIALIZATION
// ============================================================

async function initFaceMesh() {
  try {
    const faceLandmarkerModule = await import('@mediapipe/tasks-vision')

    // Handle both default and named exports
    const moduleExports = faceLandmarkerModule as any
    const FaceLandmarker = moduleExports.FaceLandmarker || moduleExports.default?.FaceLandmarker
    const FaceLandmarkerOptions = moduleExports.FaceLandmarkerOptions || moduleExports.default?.FaceLandmarkerOptions

    if (!FaceLandmarker || !FaceLandmarkerOptions) {
      throw new Error('FaceLandmarker not found in module')
    }

    const options: any = {
      baseOptions: {
        modelAssetPath: '',
        runningMode: 'IMAGE',
        minConfidence: 0.5,
      },
      numFaces: 1,
    }

    faceMesh = new FaceLandmarker(options)
    if (faceMesh.setOptions) {
      await faceMesh.setOptions(options)
    }

    console.log('MediaPipe FaceMesh initialized successfully')
  } catch (error) {
    console.error('Failed to initialize MediaPipe FaceMesh:', error)
    showNoCameraDemo()
  }
}

// ============================================================
// WEBCAM ACCESS
// ============================================================

async function setupWebcam() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false,
    })

    videoElement = document.createElement('video')
    videoElement.srcObject = stream
    videoElement.play()
    videoElement.setAttribute('playsinline', '')

    return stream
  } catch (err) {
    console.error('Webcam access denied or failed:', err)
    showNoCameraDemo()
    return null
  }
}

// ============================================================
// SESSION MANAGEMENT
// ============================================================

function startSession() {
  if (state.status !== 'idle') return

  const now = new Date()
  const sessionId = `fg_${now.toISOString()}`

  state.session = {
    id: sessionId,
    startedAt: now.toISOString(),
    focusSeconds: 0,
    distractionCount: 0,
    longestStreakSec: 0,
    ambience: CONFIG.ambienceDefault,
    notes: [],
  }

  state.status = 'focusing'
  state.remainingMs = CONFIG.sessionDurationMs
  state.distractionCount = 0
  state.currentStreakSec = 0
  state.lastGlanceMs = 0

  initAmbience()
  startTimer()
  startFaceMeshMonitoring()
  updateUI()
}

function togglePause() {
  if (state.status === 'focusing') {
    pauseSession()
  } else if (state.status === 'paused') {
    resumeSession()
  }
}

function pauseSession() {
  state.status = 'paused'
  if (state.timerInterval) {
    clearInterval(state.timerInterval)
    state.timerInterval = null
  }
  updateUI()
}

function resumeSession() {
  state.status = 'focusing'
  startTimer()
  startFaceMeshMonitoring()
  updateUI()
}

function startTimer() {
  if (state.timerInterval) clearInterval(state.timerInterval)

  state.timerInterval = setInterval(() => {
    state.remainingMs -= 1000

    if (state.remainingMs <= 0) {
      endSession()
      return
    }

    updateTimerDisplay()
  }, 1000)
}

function updateTimerDisplay() {
  const mins = Math.floor(state.remainingMs / 60000)
  const secs = Math.floor((state.remainingMs % 60000) / 1000)
  if (elements.timerDisplay) {
    elements.timerDisplay.textContent = `${mins}:${secs < 10 ? '0' : ''}${secs}`
  }

  if (elements.progressBar) {
    const progress = ((CONFIG.sessionDurationMs - state.remainingMs) / CONFIG.sessionDurationMs) * 100
    elements.progressBar.style.width = `${progress}%`
  }
}

function endSession() {
  state.status = 'ended'

  if (state.timerInterval) {
    clearInterval(state.timerInterval)
    state.timerInterval = null
  }

  stopFaceMeshMonitoring()
  saveSessionState()
  showReportCard()
}

function saveSessionState() {
  if (!state.session) return

  state.session.endedAt = new Date().toISOString()
  state.session.focusSeconds = (CONFIG.sessionDurationMs - state.remainingMs) / 1000
  state.session.distractionCount = state.distractionCount
  state.session.longestStreakSec = state.longestStreakSec

  const storedSessions: Session[] = JSON.parse(localStorage.getItem('fg_sessions') || '[]')
  storedSessions.unshift(state.session)

  const maxSessions = 100
  const sessionsToKeep = storedSessions.slice(0, maxSessions)

  localStorage.setItem('fg_sessions', JSON.stringify(sessionsToKeep))
  localStorage.setItem('fg_settings', JSON.stringify({
    graceMs: CONFIG.graceMs,
    voiceEnabled: CONFIG.voiceEnabled,
    ambience: state.session.ambience,
  }))

  state.session = null
}

function loadSessionState() {
  const storedSessions: Session[] = JSON.parse(localStorage.getItem('fg_sessions') || '[]')
  const storedSettings = JSON.parse(localStorage.getItem('fg_settings') || '{}')

  if (storedSettings.graceMs !== undefined) (CONFIG as any).graceMs = storedSettings.graceMs
  if (storedSettings.voiceEnabled !== undefined) (CONFIG as any).voiceEnabled = storedSettings.voiceEnabled
  if (storedSettings.ambience) (CONFIG as any).ambienceDefault = storedSettings.ambience
}

// ============================================================
// LOOK-AWAY DETECTION
// ============================================================

let distractionTimeout: ReturnType<typeof setTimeout> | null = null

function startFaceMeshMonitoring() {
  if (!videoElement) {
    simulateDistractionDetection()
    return
  }
  processVideoFrame()
}

function stopFaceMeshMonitoring() {
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId)
    animationFrameId = null
  }
  if (distractionTimeout !== null) {
    clearTimeout(distractionTimeout)
    distractionTimeout = null
  }
}

function processVideoFrame() {
  if (!faceMesh || !videoElement || state.status !== 'focusing') return

  animationFrameId = requestAnimationFrame(processVideoFrame)

  try {
    const detection = faceMesh.detectForVideo(videoElement, {
      returnFaceLandmarks: true,
    })

    if (detection && detection.landmarks) {
      checkLookAway(detection.landmarks)
    }
  } catch (err) {
    console.error('FaceMesh detection error:', err)
  }
}

function checkLookAway(landmarks: any[]) {
  if (!landmarks || landmarks.length < 469) return

  const leftEye = { x: landmarks[33].x, y: landmarks[33].y }
  const rightEye = { x: landmarks[362].x, y: landmarks[362].y }
  const eyeCenterX = (leftEye.x + rightEye.x) / 2
  const eyeCenterY = (leftEye.y + rightEye.y) / 2

  const leftIris = landmarks[468]
  const rightIris = landmarks[473]

  const verticalLeft = Math.abs(landmarks[159].y - landmarks[145].y)
  const verticalRight = Math.abs(landmarks[386].y - landmarks[374].y)

  const eyeCenterXNorm = eyeCenterX
  const eyeCenterYNorm = eyeCenterY

  const GLANCE_AWAY_THRESHOLD = 0.25

  const now = Date.now()

  if (eyeCenterXNorm < 0.25 || eyeCenterXNorm > 0.75 || eyeCenterYNorm < 0.25 || eyeCenterYNorm > 0.75) {
    if (state.lastGlanceMs === 0 || now - state.lastGlanceMs > CONFIG.graceMs) {
      triggerDistraction()
      state.lastGlanceMs = now
    }
  } else {
    state.lastGlanceMs = 0
  }
}

function triggerDistraction() {
  state.distractionCount++
  state.currentStreakSec = 0

  playAlarm()
  coachUser()
  updateAuraState('distracted')
  updateUI()
}

function simulateDistractionDetection() {
  setInterval(() => {
    if (state.status !== 'focusing') return
    if (Math.random() > 0.7 && state.currentStreakSec < 30) {
      triggerDistraction()
    }
  }, 5000)
}

// ============================================================
// COACH VOICE & ALARM
// ============================================================

function coachUser() {
  if (!CONFIG.voiceEnabled) return

  const messages = [
    "You looked away — refocus, champ!",
    "Eyes on prize, keep grinding!",
    "Back to work, you're doing great!",
    "Don't lose the streak, stay focused!",
  ]

  const message = messages[Math.floor(Math.random() * messages.length)]

  if ('speechSynthesis' in window) {
    const utterance = new SpeechSynthesisUtterance(message)
    utterance.rate = 1.0
    utterance.pitch = 1.0
    utterance.volume = 1.0
    window.speechSynthesis.speak(utterance)
  }
}

// ============================================================
// ALARM
// ============================================================

function playAlarm() {
  const AudioContext = window.AudioContext || (window as any).webkitAudioContext
  const audioContext = new AudioContext()
  const oscillator = audioContext.createOscillator()
  const gainNode = audioContext.createGain()

  oscillator.type = 'sawtooth'
  oscillator.frequency.value = 440
  oscillator.connect(gainNode)
  gainNode.connect(audioContext.destination)
  gainNode.gain.setValueAtTime(0.5, audioContext.currentTime)
  oscillator.start(audioContext.currentTime)
  oscillator.stop(audioContext.currentTime + 1)
}

// ============================================================
// AMBIENT GENERATOR
// ============================================================

function initAmbience() {
  if (state.ambientAudio) {
    try {
      if (state.ambientAudio.node) state.ambientAudio.node.stop()
      if (state.ambientAudio.oscillator1) state.ambientAudio.oscillator1.stop()
      if (state.ambientAudio.oscillator2) state.ambientAudio.oscillator2.stop()
    } catch (e) {
      // ignore
    }
    state.ambientAudio = null
  }

  const ambience = elements.ambienceSelect?.value || CONFIG.ambienceDefault
  updateAmbienceUI(ambience)
}

function changeAmbience(e: Event) {
  const ambience = (e.target as HTMLSelectElement).value
  updateAmbienceUI(ambience)
}

function updateAmbienceUI(ambience: string) {
  if (elements.ambienceSelect) {
    elements.ambienceSelect.value = ambience
  }

  ;(CONFIG as any).ambienceDefault = ambience
  localStorage.setItem('fg_settings', JSON.stringify({
    graceMs: CONFIG.graceMs,
    voiceEnabled: CONFIG.voiceEnabled,
    ambience,
  }))

  generateAmbienceSound(ambience)
}

function generateAmbienceSound(type: string) {
  if (state.ambientAudio) {
    try {
      if (state.ambientAudio.node) state.ambientAudio.node.stop()
      if (state.ambientAudio.oscillator1) state.ambientAudio.oscillator1.stop()
      if (state.ambientAudio.oscillator2) state.ambientAudio.oscillator2.stop()
    } catch (e) {
      // ignore
    }
    state.ambientAudio = null
  }

  try {
    const AudioContext = window.AudioContext || (window as any).webkitAudioContext
    const audioContext = new AudioContext()
    let gainNode: GainNode

    gainNode = audioContext.createGain()
    gainNode.gain.value = 0.3
    gainNode.connect(audioContext.destination)

    switch (type) {
      case 'rain':
        generateRainSound(audioContext, gainNode)
        break
      case 'binaural':
        generateBinauralSound(audioContext, gainNode)
        break
      case 'fireplace':
        generateFireplaceSound(audioContext, gainNode)
        break
      default:
        generateRainSound(audioContext, gainNode)
    }
  } catch (e) {
    console.error('Could not generate ambience sound:', e)
  }
}

function generateRainSound(audioContext: AudioContext, gainNode: GainNode) {
  const bufferSize = 44100 * 5
  const buffer = audioContext.createBuffer(1, bufferSize, 44100)
  const output = buffer.getChannelData(0)

  for (let i = 0; i < bufferSize; i++) {
    output[i] = (Math.random() * 2 - 1) * Math.exp(-i / 1000)
  }

  const whiteNoise = audioContext.createBufferSource()
  whiteNoise.buffer = buffer
  whiteNoise.connect(gainNode)
  whiteNoise.start(0)

  gainNode.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 5)

  state.ambientAudio = { audioContext, node: whiteNoise }
}

function generateBinauralSound(audioContext: AudioContext, gainNode: GainNode) {
  const leftFreq = 400
  const rightFreq = 410

  const oscillator1 = audioContext.createOscillator()
  const oscillator2 = audioContext.createOscillator()
  const gainNodeLeft = audioContext.createGain()
  const gainNodeRight = audioContext.createGain()

  oscillator1.frequency.value = leftFreq
  oscillator2.frequency.value = rightFreq

  oscillator1.connect(gainNodeLeft)
  oscillator2.connect(gainNodeRight)
  gainNodeLeft.gain.value = 0.15
  gainNodeRight.gain.value = 0.15

  oscillator1.start()
  oscillator2.start()

  gainNodeLeft.connect(gainNode)
  gainNodeRight.connect(gainNode)

  state.ambientAudio = { audioContext, oscillator1, oscillator2 }
}

function generateFireplaceSound(audioContext: AudioContext, gainNode: GainNode) {
  const bufferSize = 44100 * 5
  const buffer = audioContext.createBuffer(1, bufferSize, 44100)
  const output = buffer.getChannelData(0)

  let previous = 0
  for (let i = 0; i < bufferSize; i++) {
    const sample = Math.random() * 2 - 1
    output[i] = 0.997 * previous + sample * 0.00128 + previous * 0.00128
    previous = output[i]
  }

  const noise = audioContext.createBufferSource()
  noise.buffer = buffer
  noise.connect(gainNode)
  noise.start(0)

  const filter = audioContext.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 800
  gainNode.connect(filter)
  filter.connect(audioContext.destination)

  state.ambientAudio = { audioContext, node: noise }
}

// ============================================================
// REPORT CARD
// ============================================================

function showReportCard() {
  if (!state.session) return

  const focusSeconds = state.session.focusSeconds || 0
  const totalSeconds = CONFIG.sessionDurationMs / 1000
  const focusPercent = Math.round((focusSeconds / totalSeconds) * 100)

  const longestStreakMin = Math.floor((state.session.longestStreakSec || 0) / 60)
  const totalDistractions = state.session.distractionCount || 0

  const oneLiners = [
    "Great focus! Keep it up! 🎯",
    "Every minute counts. Well done! 💪",
    "Nice streak. You're in the zone! 🔥",
    "Almost there! Just a bit more focus! 🌟",
    "Solid work. Take a well-deserved break! ☕",
  ]
  const randomLiner = oneLiners[Math.floor(Math.random() * oneLiners.length)]

  let notesHtml = ''
  if (state.session.notes && state.session.notes.length > 0) {
    state.session.notes.forEach((note: Note) => {
      const atMin = Math.floor(note.at / 60)
      notesHtml += `<li><span class="note-time">@ ${atMin}min</span> "${note.text}"</li>`
    })
  } else {
    notesHtml = `<li>No notes taken. Add them next time!</li>`
  }

  if (elements.reportCard) {
    elements.reportCard.innerHTML = `
      <div class="max-w-2xl mx-auto p-6 bg-white text-gray-800 rounded-xl shadow-2xl">
        <div class="text-center mb-8">
          <h2 class="text-3xl font-bold mb-2">Focus Report Card</h2>
          <p class="text-gray-600">Session ended ${new Date().toLocaleTimeString()}</p>
        </div>

        <div class="grid grid-cols-2 gap-6 mb-8">
          <div>
            <p class="text-5xl font-bold ${focusPercent >= 80 ? 'text-green-600' : focusPercent >= 50 ? 'text-yellow-600' : 'text-red-600'}">
              ${focusPercent}%
            </p>
            <p class="text-sm text-gray-500">Focus Score</p>
          </div>
          <div>
            <p class="text-5xl font-bold text-green-600">${longestStreakMin}</p>
            <p class="text-sm text-gray-500">Longest Streak (min)</p>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-6 mb-8">
          <div>
            <p class="text-sm text-gray-500">Distractions</p>
            <p class="text-3xl font-bold text-red-600">${totalDistractions}</p>
          </div>
          <div>
            <p class="text-sm text-gray-500">Duration</p>
            <p class="text-3xl font-bold">${Math.floor(focusSeconds / 60)}:${(focusSeconds % 60 < 10 ? '0' : '')}${focusSeconds % 60} min</p>
          </div>
        </div>

        <div class="mt-8 p-4 bg-gray-100 rounded-lg">
          <p class="text-sm text-gray-700">${randomLiner}</p>
        </div>

        <div class="mt-8">
          <h3 class="font-medium mb-3">Notes</h3>
          <ul class="space-y-2 text-sm text-gray-600 max-h-40 overflow-y-auto">
            ${notesHtml}
          </ul>
        </div>

        <div class="mt-6 flex gap-3">
          <button id="download-btn" class="flex-1 py-2 px-4 bg-accent-500 text-white rounded hover:bg-accent-600 transition">
            Download PNG
          </button>
          <button id="new-session-btn" class="flex-1 py-2 px-4 bg-gray-700 text-white rounded hover:bg-gray-600 transition">
            New Session
          </button>
        </div>
      </div>
    `
  }

  if (elements.focusScreen) elements.focusScreen.classList.add('hidden')
  if (elements.reportScreen) elements.reportScreen.classList.remove('hidden')

  const downloadBtn = document.getElementById('download-btn')!
  downloadBtn.addEventListener('click', downloadReportCard)

  const newSessionBtn = document.getElementById('new-session-btn')!
  newSessionBtn.addEventListener('click', () => {
    if (elements.reportCard && elements.reportCard.parentElement) {
      elements.reportCard.parentElement.classList.add('hidden')
    }
    if (elements.focusScreen) elements.focusScreen.classList.remove('hidden')
    startSession()
  })
}

function downloadReportCard() {
  if (!state.session) return

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!

  canvas.width = 800
  canvas.height = 600
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  const focusSeconds = state.session.focusSeconds || 0
  const totalSeconds = CONFIG.sessionDurationMs / 1000
  const focusPercent = Math.round((focusSeconds / totalSeconds) * 100)
  const longestStreakMin = Math.floor((state.session.longestStreakSec || 0) / 60)

  ctx.fillStyle = '#000000'
  ctx.font = 'bold 48px sans-serif'
  ctx.fillText(`${focusPercent}%`, canvas.width / 2, canvas.height / 2 - 20)
  ctx.fillText(`${longestStreakMin}min`, canvas.width / 2, canvas.height / 2 + 20)

  const link = document.createElement('a')
  link.download = `focus-guardian-${new Date().toISOString().split('T')[0]}.png`
  link.href = canvas.toDataURL('image/png')
  link.click()
}

// ============================================================
// VOICE NOTES
// ============================================================

function initVoiceNotes() {
  if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
    const SpeechRecognition = ('webkitSpeechRecognition' in window)
      ? (window as any).webkitSpeechRecognition
      : (window as any).SpeechRecognition

    state.recognition = new SpeechRecognition()
    state.recognition.continuous = false
    state.recognition.interimResults = true
    state.recognition.lang = 'en-US'

    state.recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript
      addVoiceNote(transcript)
    }

    state.recognition.onerror = (event: any) => {
      console.error('Speech recognition error:', event.error)
    }
  }
}

function addVoiceNote(text: string) {
  if (!state.session) return

  const now = state.session
    ? Math.floor((CONFIG.sessionDurationMs - state.remainingMs + 1000) / 1000)
    : 0

  state.session.notes = state.session.notes || []
  state.session.notes.push({
    at: now,
    text: text.trim(),
  })

  updateNotesUI()
  saveSessionState()
}

function updateNotesUI() {
  if (!elements.notesList || !state.session) return

  let html = ''
  if (state.session.notes && state.session.notes.length > 0) {
    state.session.notes.forEach((note: Note) => {
      const atMin = Math.floor(note.at / 60)
      html += `<li><span class="note-time">@ ${atMin}min</span> "${note.text}"</li>`
    })
  } else {
    html = `<li>No notes yet. Click the mic to add some.</li>`
  }

  if (elements.notesList) {
    elements.notesList.innerHTML = html
  }
}

// ============================================================
// KEYBOARD SHORTCUTS
// ============================================================

document.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.code === 'Space') {
    e.preventDefault()
    if (state.status === 'idle' || state.status === 'ended') {
      startSession()
    } else if (state.status === 'paused') {
      resumeSession()
    } else {
      togglePause()
    }
  }

  if (e.key === 'm' || e.key === 'M') {
    toggleVoice()
  }

  if (e.key === 'r' || e.key === 'R') {
    resetSession()
  }
})

function resetSession() {
  if (state.status === 'focusing' || state.status === 'paused') {
    endSession()
    startSession()
  }
}

// ============================================================
// VOICE TOGGLE
// ============================================================

function toggleVoice() {
  ;(CONFIG as any).voiceEnabled = !CONFIG.voiceEnabled

  if (elements.voiceToggle) {
    elements.voiceToggle.checked = CONFIG.voiceEnabled
  }

  localStorage.setItem('fg_settings', JSON.stringify({
    graceMs: CONFIG.graceMs,
    voiceEnabled: CONFIG.voiceEnabled,
    ambience: CONFIG.ambienceDefault,
  }))
}

// ============================================================
// UI UPDATES
// ============================================================

function updateUI() {
  updateTimerDisplay()
  updateProgress()
  updateAuraState()
  updateStats()
  updateButtonStates()
}

function updateProgress() {
  const progress = ((CONFIG.sessionDurationMs - state.remainingMs) / CONFIG.sessionDurationMs) * 100
  if (elements.progressBar) {
    elements.progressBar.style.width = `${progress}%`
  }
}

function updateStats() {
  if (!elements.focusPercent || !elements.distractionCountEl || !elements.longestStreakEl) return

  const focusSeconds = state.session?.focusSeconds || 0
  const totalSeconds = CONFIG.sessionDurationMs / 1000
  const focusPercent = Math.round((focusSeconds / totalSeconds) * 100)

  if (elements.focusPercent) {
    elements.focusPercent.textContent = `${focusPercent}%`
  }
  if (elements.distractionCountEl) {
    elements.distractionCountEl.textContent = state.distractionCount.toString()
  }
  if (elements.longestStreakEl) {
    elements.longestStreakEl.textContent = `${Math.floor((state.longestStreakSec || 0) / 60)}:`
  }
}

function updateButtonStates() {
  if (elements.startBtn) {
    elements.startBtn.style.display = state.status === 'idle' ? 'inline-block' : 'none'
  }
  if (elements.pauseBtn) {
    elements.pauseBtn.style.display =
      ['focusing', 'paused'].includes(state.status) ? 'inline-block' : 'none'
  }
}

// ============================================================
// NO CAMERA DEMO MODE
// ============================================================

function showNoCameraDemo() {
  if (elements.focusScreen) elements.focusScreen.classList.add('hidden')

  if (elements.startScreen) {
    elements.startScreen.innerHTML = `
      <div class="p-8 text-center">
        <h2 class="text-2xl font-bold mb-4">Focus Guardian Demo Mode</h2>
        <p class="text-gray-500 mb-6">Webcam not available. Running simulated focus detection.</p>
        <button id="demo-start" class="py-2 px-6 bg-accent-500 text-white rounded hover:bg-accent-600 transition">
          Start Demo Session
        </button>
      </div>
    `
  }

  if (document.getElementById('demo-start')) {
    ;(document.getElementById('demo-start') as HTMLButtonElement).addEventListener('click', () => {
      if (elements.startScreen) elements.startScreen.classList.add('hidden')
      if (elements.focusScreen) elements.focusScreen.classList.remove('hidden')
      simulateDistractionDetection()
      startSession()
    })
  }
}

// ============================================================
// AURA VISUALIZATION
// ============================================================

function updateAuraState(status?: string) {
  if (!elements.auraCanvas || !auraCanvasCtx) return

  const canvas = elements.auraCanvas
  const ctx = auraCanvasCtx
  const rect = canvas.getBoundingClientRect()

  canvas.width = rect.width
  canvas.height = rect.height
  ctx.clearRect(0, 0, canvas.width, canvas.height)

  const currentStatus = status || state.status

  if (currentStatus === 'distracted') {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.6)'
    ctx.lineWidth = 8
  } else if (currentStatus === 'paused') {
    ctx.strokeStyle = 'rgba(239, 195, 7, 0.6)'
    ctx.lineWidth = 8
  } else if (currentStatus === 'focusing') {
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.6)'
    ctx.lineWidth = 8
  } else {
    ctx.strokeStyle = 'rgba(107, 114, 128, 0.4)'
    ctx.lineWidth = 8
  }

  const centerX = canvas.width / 2
  const centerY = canvas.height / 2
  const radius = Math.min(canvas.width, canvas.height) * 0.4

  ctx.beginPath()
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2)
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(centerX, centerY, radius * 0.6, 0, Math.PI * 2)
  ctx.strokeStyle = ctx.strokeStyle.replace('0.6)', '0.8)')
  ctx.lineWidth = 4
  ctx.stroke()
}