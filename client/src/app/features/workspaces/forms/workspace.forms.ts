import { NonNullableFormBuilder } from '@angular/forms';
import { workspaceNameValidators } from './workspace.validators';

export function createWorkspaceForm(forms: NonNullableFormBuilder) {
  return forms.group({
    name: ['', workspaceNameValidators],
  });
}
