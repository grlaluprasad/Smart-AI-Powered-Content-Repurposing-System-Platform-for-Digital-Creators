import { User, UserModel } from "./user.model";

export async function createUser(
  user: Pick<User, "username" | "email" | "password">
) {
  return UserModel.create(user);
}

export async function findUserByEmail(email: User["email"]) {
  return UserModel.findOne({ email });
}

export async function findUserById(userId: string) {
  return UserModel.findById(userId).select("-password -__v");
}

export async function findPublicChannel(userId: string) {
  return UserModel.findById(userId)
    .select("_id username bio subscribers createdAt")
    .lean();
}
