import { Validators } from '@angular/forms';

export const emailValidators = [Validators.required, Validators.email, Validators.maxLength(254)];
export const passwordValidators = [Validators.required, Validators.minLength(8), Validators.maxLength(128)];
export const codeValidators = [Validators.required, Validators.pattern(/^\d{6,10}$/)];
