/* Helpers compartidos para los <input type="number"> de la plataforma.

   Las flechitas nativas del navegador se ocultan globalmente (ver app/globals.css).
   Los conteos (dormitorios, baños, cocheras, ambientes, etc.) usan <AdminStepper>,
   que ya clampea a >= 0 y trae sus propios botones +/−.

   Para los campos tipeados que no llevan stepper (montos, superficies, %),
   `nonNegativeProps` evita que se pueda ingresar un valor negativo. */

// Bloquea el signo negativo, el "+" y la notación científica ("e").
// También bloquea ↑/↓: en un input numérico cambian el valor de a 1 (115000 → 114999).
export const blockNegativeKey = (e) => {
  if (e.key === '-' || e.key === '+' || e.key === 'e' || e.key === 'E' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
  }
};

// La rueda del mouse sobre un input numérico con foco le suma/resta 1 al valor sin avisar
// (al scrollear la página con el cursor encima). Se saca el foco para que no pase.
export const blurOnWheel = (e) => e.currentTarget.blur();

// Spread para inputs numéricos que deben ser >= 0 y no llevan botones +/−.
export const nonNegativeProps = { min: 0, onKeyDown: blockNegativeKey, onWheel: blurOnWheel };
