/**
 * Synthesizes a premium double-toned announcement chime using standard Web Audio API.
 * Safely handles gesture constraints and fails/logs gracefully if blocked.
 */
export function playAlertSound() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    
    const ctx = new AudioContextClass();
    
    // First Beep: Favorable high note
    const osc1 = ctx.createOscillator();
    const gainNode = ctx.createGain();
    
    osc1.connect(gainNode);
    gainNode.connect(ctx.destination);
    
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(880, ctx.currentTime); // A5
    gainNode.gain.setValueAtTime(0.1, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    
    osc1.start();
    osc1.stop(ctx.currentTime + 0.35);
    
    // Second Beep: Secondary tone
    setTimeout(() => {
      try {
        if (ctx.state === "closed") return;
        const osc2 = ctx.createOscillator();
        const gainNode2 = ctx.createGain();
        
        osc2.connect(gainNode2);
        gainNode2.connect(ctx.destination);
        
        osc2.type = "sine";
        osc2.frequency.setValueAtTime(1174.66, ctx.currentTime); // D6
        gainNode2.gain.setValueAtTime(0.1, ctx.currentTime);
        gainNode2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
        
        osc2.start();
        osc2.stop(ctx.currentTime + 0.3);
      } catch (err) {
        // Suppress nested exceptions
      }
    }, 140);
  } catch (error) {
    console.debug("Web Audio blocked by browser interaction restrictions:", error);
  }
}
