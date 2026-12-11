import { WebSocketServer } from 'ws';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { apiConfigService, refreshGeminiEnvironment } from './api-config.service';
import { geminiKeyRotator } from './gemini-key-rotator';

function createLiveGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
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
      const keys = apiConfigService.getApiKeys(refreshGeminiEnvironment());
      if (keys.length === 0) {
        sendToClient({ error: 'کلیلی Gemini لە سێرڤەر نەدۆزرایەوە (GEMINI_API_KEY).' });
        clientWs.close();
        return;
      }

      const triedIndices = new Set<number>();
      let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
      let activeKey = '';
      let lastConnectError: unknown = null;

      for (let attempt = 0; attempt < keys.length; attempt++) {
        const selection = geminiKeyRotator.acquireSequentialKey(keys, triedIndices);
        if (!selection) break;
        triedIndices.add(selection.index);
        activeKey = selection.key;

        try {
          const liveAi = createLiveGeminiClient(activeKey);
          session = await liveAi.live.connect({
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
                geminiKeyRotator.clearKeyCooldown(activeKey);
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
                if (content?.turnComplete) {
                  sendToClient({ turnComplete: true });
                }
                if (content?.interrupted) {
                  sendToClient({ interrupted: true });
                }
              },
              onerror: (event: any) => {
                geminiKeyRotator.markKeyCooldown(activeKey, event);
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
          geminiKeyRotator.clearKeyCooldown(activeKey);
          break;
        } catch (err) {
          lastConnectError = err;
          geminiKeyRotator.markKeyCooldown(activeKey, err);
        }
      }

      if (!session) {
        throw lastConnectError || new Error('Failed to connect to Live API across key pool.');
      }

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
          } else if (parsed.context?.systemInstruction) {
            const instruction = String(parsed.context.systemInstruction).trim().slice(0, 14_000);
            if (instruction && typeof session.sendContextUpdate === 'function') {
              session.sendContextUpdate({ systemInstruction: instruction });
            }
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
