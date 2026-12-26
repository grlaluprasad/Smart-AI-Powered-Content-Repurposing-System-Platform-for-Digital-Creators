import { getModelForClass, prop, pre } from "@typegoose/typegoose";
import crypto from "crypto";

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hash] = parts;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return (
    expected.length === candidate.length &&
    crypto.timingSafeEqual(candidate, expected)
  );
}

@pre<User>("save", async function (next) {
  if (this.isModified("password") || this.isNew) {
    this.password = hashPasswordScrypt(this.password);
    return next();
  }
})
export class User {
  @prop({ required: true, unique: true })
  public username: string;

  @prop({ required: true, unique: true })
  public email: string;

  @prop({ required: true })
  public password: string;

  @prop({ default: "" })
  public bio?: string;

  @prop({ type: () => [String], default: [] })
  public subscribers?: string[];

  public async comparePassword(password: string): Promise<boolean> {
    return verifyPasswordScrypt(password, this.password);
  }
}

export const UserModel = getModelForClass(User, {
  schemaOptions: {
    timestamps: true,
  },
});
