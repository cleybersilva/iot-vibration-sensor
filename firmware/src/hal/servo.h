#pragma once

// Servo do flap (PWM 50 Hz por LEDC), com movimento suave numa tarefa própria.
namespace servo {

void begin();
void setTarget(float deg);  // limitado a 0..180
float target();
float position();           // ângulo atual (anda até o alvo a FLAP_VEL_DEG_S)
bool moving();
bool busy();               // movendo ou parou há menos de 1 s: a vibração medida inclui o próprio servo

}  // namespace servo
