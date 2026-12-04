import { NonNullableFormBuilder } from '@angular/forms';
import { codeValidators, emailValidators, passwordValidators } from './auth.validators';

export function createCredentialsForm(forms: NonNullableFormBuilder) {
  return forms.group({
    email: ['', emailValidators],
    password: ['', passwordValidators],
  });
}

export function createVerificationForm(forms: NonNullableFormBuilder) {
  return forms.group({
    email: ['', emailValidators],
    code: ['', codeValidators],
  });
}
