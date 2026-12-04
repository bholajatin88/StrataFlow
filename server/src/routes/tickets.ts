import cookieParser from 'cookie-parser';
import { Router } from 'express';
import { createTicketController } from '../controllers/tickets.ts';
import { authOrigin } from '../middleware/auth-origin.ts';
import { requireWorkspace } from '../middleware/workspace.ts';
import type { AuthService } from '../services/auth.ts';
import type { TicketService } from '../services/tickets.ts';

export function createTicketRouter(auth: AuthService, tickets: TicketService, clientOrigin: string | undefined) {
  const router = Router({ mergeParams: true });
  const controller = createTicketController(tickets);

  router.use(authOrigin(clientOrigin));
  router.use(cookieParser());
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(requireWorkspace(auth));
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:ticketId', controller.get);
  router.patch('/:ticketId', controller.update);
  router.delete('/:ticketId', controller.remove);
  return router;
}
