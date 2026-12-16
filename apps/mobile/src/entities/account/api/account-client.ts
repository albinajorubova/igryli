import { accountEmptyResponseSchema, accountGamesSchema, accountLoginResponseSchema, accountProfileSchema, type AccountProfileUpdate } from "@sudoku/shared";
import { createHttpClient } from "../../../shared/api/http";

export function createAccountClient(origin: string, fetcher: typeof fetch = fetch) {
  const { request } = createHttpClient(origin, fetcher);

  return {
    games(credential: string) {
      return request("GET", "/api/account/games", accountGamesSchema, { credential });
    },
    requestCode(email: string) {
      return request("POST", "/api/account/login-code", accountEmptyResponseSchema, { body: { email } });
    },
    login(email: string, code: string) {
      return request("POST", "/api/account/login", accountLoginResponseSchema, { body: { email, code } });
    },
    profile(credential: string) {
      return request("GET", "/api/account", accountProfileSchema, { credential });
    },
    save(credential: string, body: AccountProfileUpdate) {
      return request("PATCH", "/api/account", accountProfileSchema, { credential, body });
    },
    logout(credential: string) {
      return request("POST", "/api/account/logout", accountEmptyResponseSchema, { credential });
    },
  };
}
