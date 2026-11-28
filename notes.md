3. Monitor de vibração para manutenção preditiva

Detecta vibração anormal em uma máquina: coloque a placa sobre um motor, ventilador ou máquina de lavar.

- Sensores: o acelerômetro de 3 eixos com amostragem rápida, usando a interrupção no D34, e o sensor de som como segundo sinal.
- Saídas:
  - O OLED mostra o espectro de frequência (FFT) em barras.
  - O bar graph mostra a intensidade da vibração.
  - O LED RGB e o relé disparam alarme ou desligam a máquina.
- Engenharia:
  - Aplicar FFT no ESP32 (biblioteca arduinoFFT) para achar a frequência dominante.
  - Calcular o RMS de vibração.
  - Aprender o perfil "normal" da máquina, como na calibração do detector de presença, e alertar quando houver desvio.
  - O botão (D27) serve para recalibrar.
  - Opcional: enviar alertas por Wi-Fi ou Telegram.
