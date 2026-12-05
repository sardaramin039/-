import { WebSocketServer } from 'ws';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { apiConfigService, refreshGeminiEnvironment } from './api-config.service';

let liveAiClient: GoogleGenAI | null = null;
let liveAiKeySnapshot = '';

function getLiveGeminiClient(): GoogleGenAI | null {
  const apiKey = apiConfigService.getApiKeys(refreshGeminiEnvironment())[0] || '';
  if (!apiKey) {
    return null;
  }
  if (!liveAiClient || liveAiKeySnapshot !== apiKey) {
    liveAiKeySnapshot = apiKey;
    liveAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }
  return liveAiClient;
}

export function setupGeminiLiveWebSocket(wss: WebSocketServer): void {
  wss.on('connection', async (clientWs: any) => {
    const sendToClient = (payload: Record<string, unknown>) => {
      try {
        if (clientWs.readyState === 1) {
          clientWs.send(JSON.stringify(payload));
        }
      } catch {}
    };

    try {
      const liveAi = getLiveGeminiClient();
      if (!liveAi) {
        sendToClient({ error: 'کلیلی Gemini لە سێرڤەر نەدۆزرایەوە (GEMINI_API_KEY).' });
        clientWs.close();
        return;
      }

      const session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } }
          },
          systemInstruction: 'You are an intelligent, scholarly Kurdish academic assistant for thesis research.'
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendToClient({ audio: part.inlineData.data });
              }
            }
            if (content?.inputTranscription?.text) {
              sendToClient({ inputTranscript: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              sendToClient({
                outputTranscript: content.outputTranscription.text,
                transcript: content.outputTranscription.text
              });
            }
            if (content?.interrupted) {
              sendToClient({ interrupted: true });
            }
          },
          onerror: (event: any) => {
            console.error('Gemini Live session error:', event?.message || event);
            sendToClient({ error: 'Live API session encountered an upstream error.' });
          },
          onclose: () => {
            try {
              if (clientWs.readyState === 1) {
                clientWs.close();
              }
            } catch {}
          }
        }
      });

      clientWs.on('message', (data: any) => {
        try {
          const parsed = JSON.parse(data.toString());
          if (parsed.audio) {
            session.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' }
            });
          } else if (parsed.video) {
            session.sendRealtimeInput({
              video: { data: parsed.video, mimeType: parsed.mimeType || 'image/jpeg' }
            });
          } else if (parsed.text) {
            session.sendRealtimeInput({
              text: parsed.text
            });
          }
        } catch (err) {
          console.warn('Live API socket message parse error:', err);
        }
      });

      clientWs.on('close', () => {
        try {
          session.close();
        } catch {}
      });
    } catch (err) {
      console.error('Failed to establish Live API session:', err);
      sendToClient({ error: 'Failed to connect to Live API session' });
      try {
        clientWs.close();
      } catch {}
    }
  });
}
