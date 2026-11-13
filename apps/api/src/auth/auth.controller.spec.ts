import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { REFRESH_COOKIE } from './cookies';
import type { AuthService } from './auth.service';
import type { AppConfigService } from '../config/config.service';
import type { StagePresence } from '../public/stage-presence';

function setup(loggedIn: jest.Mock = jest.fn()) {
  const auth = {
    login: jest.fn().mockResolvedValue({
      tokens: { accessToken: 'a', refreshToken: 'r' },
      user: { id: 'user-1', email: 'ama@example.com', displayName: 'Ama' },
    }),
    refresh: jest.fn().mockResolvedValue({ accessToken: 'a2', refreshToken: 'r2' }),
  };
  const config = {
    get: (k: string) => ({ ACCESS_TOKEN_TTL: '15m', REFRESH_TOKEN_TTL_DAYS: 7 } as Record<string, unknown>)[k],
  };
  const presence = { loggedIn, openedRound: jest.fn() };
  const controller = new AuthController(
    auth as unknown as AuthService,
    config as unknown as AppConfigService,
    presence as unknown as StagePresence,
  );
  const res = { cookie: jest.fn(), clearCookie: jest.fn() } as unknown as Response;
  const req = { headers: {}, ip: '203.0.113.9', cookies: { [REFRESH_COOKIE]: 'r' } } as unknown as Request;
  return { controller, presence, res, req };
}

describe('AuthController stage presence', () => {
  it('announces the user after a successful login, without changing the response', async () => {
    const { controller, presence, res, req } = setup();
    const body = await controller.login({ email: 'ama@example.com', password: 'x' }, req, res);

    expect(presence.loggedIn).toHaveBeenCalledWith('user-1');
    expect(body).toEqual({ user: { id: 'user-1', email: 'ama@example.com', displayName: 'Ama' } });
  });

  it('still logs in when the announcement throws', async () => {
    const { controller, res, req } = setup(
      jest.fn().mockImplementation(() => {
        throw new Error('stage down');
      }),
    );

    await expect(
      controller.login({ email: 'ama@example.com', password: 'x' }, req, res),
    ).resolves.toEqual({ user: expect.objectContaining({ id: 'user-1' }) });
  });

  it('does not announce on a token refresh', async () => {
    const { controller, presence, res, req } = setup();
    await controller.refresh(req, res);

    expect(presence.loggedIn).not.toHaveBeenCalled();
  });
});
