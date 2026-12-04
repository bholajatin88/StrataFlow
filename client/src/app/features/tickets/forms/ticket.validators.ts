import { Validators } from '@angular/forms';

export const titleValidators = [Validators.required, Validators.pattern(/\S/), Validators.maxLength(200)];
export const descriptionValidators = [Validators.required, Validators.pattern(/\S/), Validators.maxLength(10000)];
