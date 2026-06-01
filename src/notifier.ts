import nodemailer from "nodemailer";
import { AppConfig, CheckResult } from "./types.js";

export class EmailNotifier {
  private readonly transporter;

  constructor(private readonly config: AppConfig["smtp"]) {
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass
      }
    });
  }

  async sendAvailabilityAlert(result: CheckResult): Promise<void> {
    const availableSeatsText = result.availableSeatGroups.join(" | ");
    const leadSeatGroup = result.availableSeatGroups[0];
    const checkedAtIst = new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "medium",
      hour12: true
    }).format(new Date(result.checkedAt));
    const showtimesText =
      result.showtimes && result.showtimes.length > 0
        ? result.showtimes.join(" | ")
        : "No showtimes parsed from page";
    const subject =
      result.target.provider === "ticketnew" || result.target.provider === "district"
        ? result.target.availability.subject ?? "Peddi Bookings Opened"
        : `${leadSeatGroup} available | ${result.target.label}`;
    const text =
      result.target.provider === "ticketnew" || result.target.provider === "district"
        ? [
            `Update(s): ${availableSeatsText}`,
            `Movie: ${result.target.availability.movieTitle ?? "Peddi"}`,
            `Date: ${result.target.availability.dateLabel ?? "See page"}`,
            `Showtime(s): ${showtimesText}`,
            `${result.target.label} was updated on ${result.target.provider}.`,
            `URL: ${result.target.url}`,
            `Checked at: ${checkedAtIst} IST`,
            `Reason: ${result.details}`
          ].join("\n")
        : [
            `Seat(s): ${availableSeatsText}`,
            `${result.target.label} looks available on ${result.target.provider}.`,
            `URL: ${result.target.url}`,
            `Checked at: ${result.checkedAt}`,
            `Reason: ${result.details}`
          ].join("\n");

    await this.transporter.sendMail({
      from: this.config.from,
      to: this.config.to,
      subject,
      text
    });
  }

  async sendSystemAlert(subject: string, lines: string[]): Promise<void> {
    await this.transporter.sendMail({
      from: this.config.from,
      to: this.config.to,
      subject,
      text: lines.join("\n")
    });
  }
}
