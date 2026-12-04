import { NonNullableFormBuilder } from '@angular/forms';
import type { TicketPriority, TicketStatus } from '../models/ticket.model';
import { descriptionValidators, titleValidators } from './ticket.validators';

export function createTicketForm(forms: NonNullableFormBuilder) {
  return forms.group({
    title: ['', titleValidators],
    description: ['', descriptionValidators],
    status: forms.control<TicketStatus>('OPEN'),
    priority: forms.control<TicketPriority>('MEDIUM'),
  });
}
