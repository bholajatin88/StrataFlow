import { Validators } from '@angular/forms';

export const workspaceNameValidators = [
  Validators.required,
  Validators.pattern(/\S/),
  Validators.maxLength(100),
];
