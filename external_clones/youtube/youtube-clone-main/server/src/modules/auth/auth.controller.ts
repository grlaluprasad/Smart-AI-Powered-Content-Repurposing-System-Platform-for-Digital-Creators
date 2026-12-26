import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import omit from "../../helpers/omit";
import { findUserByEmail, findUserById } from "../user/user.service";
import { LoginBody } from "./auth.schema";
import { signJwt } from "./auth.utils";

export async function loginHandler(
  req: Request<{}, {}, LoginBody>,
  res: Response
) {
  const { email, password } = req.body;

  const user = await findUserByEmail(email);

  if (!user || !(await user.comparePassword(password))) {
    return res
      .status(StatusCodes.UNAUTHORIZED)
      .send("Invalid email or password");
  }

  const payload = omit(user.toJSON(), ["password", "__v"]);

  const jwt = signJwt(payload);

  res.cookie("accessToken", jwt, {
    maxAge: 3.154e10, // 1 year
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: false,
  });

  return res.status(StatusCodes.OK).send(jwt);
}

export async function logoutHandler(_req: Request, res: Response) {
  res.clearCookie("accessToken", {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: false,
  });
  return res.status(StatusCodes.OK).json({ ok: true });
}

export async function sessionHandler(_req: Request, res: Response) {
  const tokenUser = res.locals.user as { _id?: string } | undefined;
  if (!tokenUser?._id) {
    return res.status(StatusCodes.OK).json({ authenticated: false, user: null });
  }

  const dbUser = await findUserById(String(tokenUser._id));
  if (!dbUser) {
    return res.status(StatusCodes.OK).json({ authenticated: false, user: null });
  }

  return res.status(StatusCodes.OK).json({
    authenticated: true,
    user: {
      _id: String(dbUser._id),
      username: dbUser.username,
      email: dbUser.email,
      bio: dbUser.bio || "",
      subscribersCount: Array.isArray(dbUser.subscribers)
        ? dbUser.subscribers.length
        : 0,
      createdAt: (dbUser as any).createdAt,
    },
  });
}
