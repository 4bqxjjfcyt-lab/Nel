/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { Mic, MicOff, Volume2, Music, Settings2, Info, Circle, Square, Download, Trash2, Youtube, FileAudio, Clock, ShieldCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

export default function App() {
  const [isActive, setIsActive] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [musicVolume, setMusicVolume] = useState(0.5);
  const [latency, setLatency] = useState(0); // in milliseconds
  const [noiseCancelling, setNoiseCancelling] = useState(false);
  const [reverbLevel, setReverbLevel] = useState(0.3);
  const [error, setError] = useState<string | null>(null);
  const [musicFile, setMusicFile] = useState<File | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState<string>('');
  const [musicMode, setMusicMode] = useState<'file' | 'youtube'>('file');
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const musicSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const musicGainNodeRef = useRef<GainNode | null>(null);
  const musicDelayNodeRef = useRef<DelayNode | null>(null);
  const musicBufferRef = useRef<AudioBuffer | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const reverbNodeRef = useRef<ConvolverNode | null>(null);
  const reverbGainRef = useRef<GainNode | null>(null);
  const dryGainRef = useRef<GainNode | null>(null);
  const analyzerRef = useRef<AnalyserNode | null>(null);
  const recorderDestinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const animationFrameRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const getYoutubeId = (url: string) => {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setMusicFile(file);
      setIsMusicPlaying(false);
      if (musicSourceRef.current) {
        musicSourceRef.current.stop();
        musicSourceRef.current = null;
      }
      
      // Pre-decode the buffer if context exists
      if (audioContextRef.current) {
        const arrayBuffer = await file.arrayBuffer();
        musicBufferRef.current = await audioContextRef.current.decodeAudioData(arrayBuffer);
      }
    }
  };

  const toggleMusic = async () => {
    if (!audioContextRef.current || !musicFile) {
      if (!isActive) await startMic();
      if (!audioContextRef.current || !musicFile) return;
    }

    if (isMusicPlaying) {
      musicSourceRef.current?.stop();
      musicSourceRef.current = null;
      setIsMusicPlaying(false);
    } else {
      if (!musicBufferRef.current) {
        const arrayBuffer = await musicFile.arrayBuffer();
        musicBufferRef.current = await audioContextRef.current.decodeAudioData(arrayBuffer);
      }

      const source = audioContextRef.current.createBufferSource();
      source.buffer = musicBufferRef.current;
      
      const musicGain = audioContextRef.current.createGain();
      musicGain.gain.value = musicVolume;
      musicGainNodeRef.current = musicGain;

      const musicDelay = audioContextRef.current.createDelay(1.0); // Max 1 second delay
      musicDelay.delayTime.value = latency / 1000;
      musicDelayNodeRef.current = musicDelay;

      source.connect(musicDelay);
      musicDelay.connect(musicGain);
      musicGain.connect(audioContextRef.current.destination);
      
      // Also connect to recorder if active
      if (recorderDestinationRef.current) {
        musicGain.connect(recorderDestinationRef.current);
      }
      
      source.start(0);
      source.onended = () => setIsMusicPlaying(false);
      musicSourceRef.current = source;
      setIsMusicPlaying(true);
    }
  };

  const startRecording = () => {
    if (!recorderDestinationRef.current) return;
    
    recordedChunksRef.current = [];
    const mediaRecorder = new MediaRecorder(recorderDestinationRef.current.stream);
    
    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) {
        recordedChunksRef.current.push(e.data);
      }
    };
    
    mediaRecorder.onstop = () => {
      const blob = new Blob(recordedChunksRef.current, { type: 'audio/webm' });
      const url = URL.createObjectURL(blob);
      setRecordedUrl(url);
    };
    
    mediaRecorder.start();
    mediaRecorderRef.current = mediaRecorder;
    setIsRecording(true);
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const clearRecording = () => {
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }
  };

  // Create a simple impulse response for reverb
  const createReverbBuffer = (context: AudioContext) => {
    const length = context.sampleRate * 2; // 2 seconds
    const buffer = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2);
      }
    }
    return buffer;
  };

  const startMic = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: noiseCancelling,
          noiseSuppression: noiseCancelling,
          autoGainControl: noiseCancelling
        } 
      });
      
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const context = new AudioContextClass({ latencyHint: 'interactive' });
      audioContextRef.current = context;
      streamRef.current = stream;

      const source = context.createMediaStreamSource(stream);
      sourceRef.current = source;

      const analyzer = context.createAnalyser();
      analyzer.fftSize = 256;
      analyzerRef.current = analyzer;

      const gainNode = context.createGain();
      gainNode.gain.value = volume;
      gainNodeRef.current = gainNode;

      // Reverb setup
      const reverb = context.createConvolver();
      reverb.buffer = createReverbBuffer(context);
      reverbNodeRef.current = reverb;

      const reverbGain = context.createGain();
      reverbGain.gain.value = reverbLevel;
      reverbGainRef.current = reverbGain;

      const dryGain = context.createGain();
      dryGain.gain.value = 1 - reverbLevel;
      dryGainRef.current = dryGain;

      // Recorder destination setup
      const recorderDestination = context.createMediaStreamDestination();
      recorderDestinationRef.current = recorderDestination;

      // Routing: Source -> Analyzer -> Split (Dry/Reverb) -> Gain -> Destination
      source.connect(analyzer);
      
      // Dry path
      source.connect(dryGain);
      dryGain.connect(gainNode);

      // Wet path (reverb)
      source.connect(reverb);
      reverb.connect(reverbGain);
      reverbGain.connect(gainNode);

      gainNode.connect(context.destination);
      gainNode.connect(recorderDestination);

      setIsActive(true);
      setError(null);
      drawVisualizer();
    } catch (err) {
      console.error('Error accessing microphone:', err);
      setError('Could not access microphone. Please ensure you have granted permission.');
    }
  };

  const stopMic = () => {
    if (isRecording) {
      stopRecording();
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
    }
    setIsActive(false);
    recorderDestinationRef.current = null;
  };

  const drawVisualizer = () => {
    if (!analyzerRef.current || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyzerRef.current.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const renderFrame = () => {
      animationFrameRef.current = requestAnimationFrame(renderFrame);
      analyzerRef.current!.getByteFrequencyData(dataArray);

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      const barWidth = (canvas.width / bufferLength) * 2.5;
      let barHeight;
      let x = 0;

      for (let i = 0; i < bufferLength; i++) {
        barHeight = dataArray[i] / 2;
        
        const hue = (i / bufferLength) * 360;
        ctx.fillStyle = `hsla(${hue}, 80%, 60%, 0.8)`;
        ctx.fillRect(x, canvas.height - barHeight, barWidth, barHeight);

        x += barWidth + 1;
      }
    };

    renderFrame();
  };

  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.setTargetAtTime(volume, audioContextRef.current!.currentTime, 0.1);
    }
  }, [volume]);

  useEffect(() => {
    if (reverbGainRef.current && dryGainRef.current) {
      reverbGainRef.current.gain.setTargetAtTime(reverbLevel, audioContextRef.current!.currentTime, 0.1);
      dryGainRef.current.gain.setTargetAtTime(1 - reverbLevel, audioContextRef.current!.currentTime, 0.1);
    }
  }, [reverbLevel]);

  useEffect(() => {
    if (isActive) {
      stopMic();
      startMic();
    }
  }, [noiseCancelling]);

  useEffect(() => {
    if (musicGainNodeRef.current) {
      musicGainNodeRef.current.gain.setTargetAtTime(musicVolume, audioContextRef.current!.currentTime, 0.1);
    }
  }, [musicVolume]);

  useEffect(() => {
    if (musicDelayNodeRef.current) {
      musicDelayNodeRef.current.delayTime.setTargetAtTime(latency / 1000, audioContextRef.current!.currentTime, 0.1);
    }
  }, [latency]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans selection:bg-indigo-500/30">
      {/* Background Glow */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-[10%] -left-[10%] w-[40%] h-[40%] bg-indigo-600/20 blur-[120px] rounded-full" />
        <div className="absolute -bottom-[10%] -right-[10%] w-[40%] h-[40%] bg-purple-600/20 blur-[120px] rounded-full" />
      </div>

      <main className="relative z-10 max-w-lg mx-auto px-6 py-12 flex flex-col min-h-screen">
        <header className="mb-12 text-center">
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-medium mb-4"
          >
            <Music size={14} />
            <span>KARAOKE MODE ACTIVE</span>
          </motion.div>
          <h1 className="text-4xl font-bold tracking-tight mb-2 bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
            Karaoke Mic Pro
          </h1>
          <p className="text-slate-400 text-sm">
            Turn your phone into a professional stage microphone.
          </p>
        </header>

        <section className="flex-1 flex flex-col items-center justify-center gap-8">
          {/* Visualizer Canvas */}
          <div className="relative w-full aspect-video bg-slate-900/50 rounded-2xl border border-slate-800 overflow-hidden backdrop-blur-sm">
            <canvas 
              ref={canvasRef} 
              className="w-full h-full"
              width={400}
              height={200}
            />
            {!isActive && (
              <div className="absolute inset-0 flex items-center justify-center text-slate-500 text-sm font-medium">
                Visualizer Ready
              </div>
            )}
          </div>

          {/* Main Control Button */}
          <div className="relative">
            <AnimatePresence mode="wait">
              {!isActive ? (
                <motion.button
                  key="start"
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 1.1, opacity: 0 }}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={startMic}
                  className="w-32 h-32 rounded-full bg-indigo-600 flex items-center justify-center shadow-[0_0_50px_-12px_rgba(79,70,229,0.5)] hover:bg-indigo-500 transition-colors group"
                >
                  <Mic size={48} className="text-white group-hover:scale-110 transition-transform" />
                </motion.button>
              ) : (
                <motion.button
                  key="stop"
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 1.1, opacity: 0 }}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={stopMic}
                  className="w-32 h-32 rounded-full bg-rose-600 flex items-center justify-center shadow-[0_0_50px_-12px_rgba(225,29,72,0.5)] hover:bg-rose-500 transition-colors group"
                >
                  <MicOff size={48} className="text-white group-hover:scale-110 transition-transform" />
                </motion.button>
              )}
            </AnimatePresence>
            
            {isActive && (
              <motion.div 
                animate={{ scale: [1, 1.2, 1], opacity: [0.5, 0.2, 0.5] }}
                transition={{ duration: 2, repeat: Infinity }}
                className="absolute inset-0 rounded-full bg-indigo-500 -z-10 blur-xl"
              />
            )}
          </div>

          {/* Recording Controls */}
          <div className="flex flex-col items-center gap-4 w-full">
            <div className="flex items-center gap-4">
              {isActive && !recordedUrl && (
                <motion.button
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  onClick={isRecording ? stopRecording : startRecording}
                  className={`flex items-center gap-2 px-6 py-3 rounded-full font-medium transition-all ${
                    isRecording 
                      ? 'bg-rose-500 text-white animate-pulse' 
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square size={18} fill="currentColor" />
                      <span>Stop Recording</span>
                    </>
                  ) : (
                    <>
                      <Circle size={18} fill="currentColor" className="text-rose-500" />
                      <span>Start Recording</span>
                    </>
                  )}
                </motion.button>
              )}

              {recordedUrl && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="flex items-center gap-2"
                >
                  <a 
                    href={recordedUrl} 
                    download="karaoke-recording.webm"
                    className="flex items-center gap-2 px-6 py-3 rounded-full bg-emerald-600 text-white font-medium hover:bg-emerald-500 transition-all"
                  >
                    <Download size={18} />
                    <span>Download Recording</span>
                  </a>
                  <button 
                    onClick={clearRecording}
                    className="p-3 rounded-full bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-rose-400 transition-all"
                    title="Delete Recording"
                  >
                    <Trash2 size={18} />
                  </button>
                </motion.div>
              )}
            </div>
            
            {isRecording && (
              <motion.p 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-xs text-rose-400 font-medium tracking-widest uppercase"
              >
                Recording in progress...
              </motion.p>
            )}
          </div>

          {/* Karaoke Track Section */}
          <div className="w-full bg-slate-900/40 p-5 rounded-3xl border border-slate-800/50 backdrop-blur-md space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex gap-4">
                <button 
                  onClick={() => setMusicMode('file')}
                  className={`text-sm font-semibold flex items-center gap-2 transition-colors ${musicMode === 'file' ? 'text-indigo-400' : 'text-slate-500 hover:text-slate-400'}`}
                >
                  <FileAudio size={16} />
                  File
                </button>
                <button 
                  onClick={() => setMusicMode('youtube')}
                  className={`text-sm font-semibold flex items-center gap-2 transition-colors ${musicMode === 'youtube' ? 'text-rose-400' : 'text-slate-500 hover:text-slate-400'}`}
                >
                  <Youtube size={16} />
                  YouTube
                </button>
              </div>
              
              {musicMode === 'file' && (
                <label className="text-xs text-indigo-400 font-medium cursor-pointer hover:text-indigo-300 transition-colors">
                  {musicFile ? 'Change File' : 'Select File'}
                  <input type="file" accept="audio/*" onChange={handleFileChange} className="hidden" />
                </label>
              )}
            </div>
            
            {musicMode === 'file' ? (
              musicFile ? (
                <div className="flex items-center gap-4">
                  <button 
                    onClick={toggleMusic}
                    className="flex-shrink-0 w-10 h-10 rounded-full bg-indigo-500/20 flex items-center justify-center text-indigo-400 hover:bg-indigo-500/30 transition-colors"
                  >
                    {isMusicPlaying ? <div className="w-3 h-3 bg-indigo-400 rounded-sm" /> : <div className="w-0 h-0 border-t-[6px] border-t-transparent border-l-[10px] border-l-indigo-400 border-b-[6px] border-b-transparent ml-1" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-slate-200 truncate">{musicFile.name}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <Volume2 size={12} className="text-slate-500" />
                      <input 
                        type="range" 
                        min="0" 
                        max="1" 
                        step="0.01" 
                        value={musicVolume}
                        onChange={(e) => setMusicVolume(parseFloat(e.target.value))}
                        className="flex-1 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic text-center py-2">
                  Upload a track to play it along with your voice.
                </p>
              )
            ) : (
              <div className="space-y-4">
                <div className="relative">
                  <input 
                    type="text" 
                    placeholder="Paste YouTube URL here..."
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    className="w-full bg-slate-800/50 border border-slate-700 rounded-xl px-4 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-rose-500/50 transition-colors"
                  />
                  <Youtube size={16} className="absolute right-3 top-2.5 text-slate-600" />
                </div>
                
                {getYoutubeId(youtubeUrl) && (
                  <div className="aspect-video w-full rounded-xl overflow-hidden border border-slate-800 bg-black">
                    <iframe
                      width="100%"
                      height="100%"
                      src={`https://www.youtube.com/embed/${getYoutubeId(youtubeUrl)}?enablejsapi=1&origin=${window.location.origin}`}
                      title="YouTube Karaoke Track"
                      frameBorder="0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    ></iframe>
                  </div>
                )}
                
                {!getYoutubeId(youtubeUrl) && youtubeUrl && (
                  <p className="text-[10px] text-rose-400/70 text-center">Invalid YouTube URL. Please use a direct link.</p>
                )}
              </div>
            )}
          </div>

          {/* Mic Controls */}
          <div className="w-full space-y-6 bg-slate-900/40 p-6 rounded-3xl border border-slate-800/50 backdrop-blur-md">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-medium">
                <div className="flex items-center gap-2 text-slate-300">
                  <Volume2 size={14} />
                  <span>Mic Volume</span>
                </div>
                <span className="text-indigo-400">{Math.round(volume * 100)}%</span>
              </div>
              <input 
                type="range" 
                min="0" 
                max="1.5" 
                step="0.01" 
                value={volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-medium">
                <div className="flex items-center gap-2 text-slate-300">
                  <Settings2 size={14} />
                  <span>Mic Reverb</span>
                </div>
                <span className="text-purple-400">{Math.round(reverbLevel * 100)}%</span>
              </div>
              <input 
                type="range" 
                min="0" 
                max="0.8" 
                step="0.01" 
                value={reverbLevel}
                onChange={(e) => setReverbLevel(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-purple-500"
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-medium">
                <div className="flex items-center gap-2 text-slate-300">
                  <ShieldCheck size={14} />
                  <span>Noise Cancelling</span>
                </div>
                <button 
                  onClick={() => setNoiseCancelling(!noiseCancelling)}
                  className={`w-10 h-5 rounded-full transition-colors relative ${noiseCancelling ? 'bg-indigo-500' : 'bg-slate-700'}`}
                >
                  <motion.div 
                    animate={{ x: noiseCancelling ? 20 : 2 }}
                    className="absolute top-1 left-0 w-3 h-3 bg-white rounded-full shadow-sm"
                  />
                </button>
              </div>
              <p className="text-[10px] text-slate-500 text-center">
                Reduces background noise but may add slight latency.
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-medium">
                <div className="flex items-center gap-2 text-slate-300">
                  <Clock size={14} />
                  <span>Latency Adjustment</span>
                </div>
                <span className="text-emerald-400">{latency}ms</span>
              </div>
              <input 
                type="range" 
                min="0" 
                max="500" 
                step="1" 
                value={latency}
                onChange={(e) => setLatency(parseInt(e.target.value))}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
              />
              <p className="text-[10px] text-slate-500 text-center">
                Adjust this if your voice feels out of sync with the music.
              </p>
            </div>
          </div>
        </section>

        {error && (
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-8 p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-sm text-center"
          >
            {error}
          </motion.div>
        )}

        <footer className="mt-12 pt-8 border-t border-slate-800/50">
          <div className="flex items-start gap-3 p-4 bg-indigo-500/5 rounded-2xl border border-indigo-500/10">
            <Info size={18} className="text-indigo-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-400 leading-relaxed">
              <p className="font-medium text-indigo-300 mb-1">Pro Tip for Karaoke:</p>
              <p>
                Use <strong>headphones</strong> to avoid audio feedback (screeching). 
                On mobile, this app will continue to capture audio if you switch tabs, 
                but some browsers may pause audio if the screen is locked.
              </p>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
