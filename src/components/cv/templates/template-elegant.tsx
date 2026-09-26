// ============================================================
// CVDirect — Modèle « Élégant » : bandeau d'en-tête affirmé
// ============================================================

import {
  Bullets,
  CONTACT_ICONS,
  ContactLine,
  INK,
  INK_MUTED,
  INK_SOFT,
  SANS_STACK,
  TemplateProps,
  formatPeriod,
  withAlpha,
} from "./shared";

export function TemplateElegant({ data, accent }: TemplateProps) {
  const softRule = withAlpha(accent.hex, 0.25);

  return (
    <div style={{ minHeight: "1123px", fontFamily: SANS_STACK, color: INK }}>
      {/* Bandeau d'en-tête */}
      <header style={{ background: accent.hex, color: "#ffffff", padding: "34px 40px 30px" }}>
        <div style={{ fontSize: "28px", fontWeight: 700, lineHeight: 1.15, color: "#ffffff" }}>
          {data.fullName}
        </div>
        {data.jobTitle.trim() ? (
          <div style={{ fontSize: "14px", color: "rgba(255, 255, 255, 0.9)", marginTop: "4px" }}>
            {data.jobTitle}
          </div>
        ) : null}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "6px 18px",
            marginTop: "14px",
          }}
        >
          <ContactLine
            icon={CONTACT_ICONS.mail}
            text={data.email}
            color="rgba(255, 255, 255, 0.85)"
            iconColor="rgba(255, 255, 255, 0.85)"
          />
          <ContactLine
            icon={CONTACT_ICONS.phone}
            text={data.phone}
            color="rgba(255, 255, 255, 0.85)"
            iconColor="rgba(255, 255, 255, 0.85)"
          />
          <ContactLine
            icon={CONTACT_ICONS.mapPin}
            text={[data.address, data.postalCode, data.city, data.country]
              .filter((part) => part.trim())
              .join(" ")}
            color="rgba(255, 255, 255, 0.85)"
            iconColor="rgba(255, 255, 255, 0.85)"
          />
          <ContactLine
            icon={CONTACT_ICONS.globe}
            text={data.website}
            color="rgba(255, 255, 255, 0.85)"
            iconColor="rgba(255, 255, 255, 0.85)"
          />
          <ContactLine
            icon={CONTACT_ICONS.linkedin}
            text={data.linkedin}
            color="rgba(255, 255, 255, 0.85)"
            iconColor="rgba(255, 255, 255, 0.85)"
          />
        </div>
      </header>

      <div style={{ padding: "28px 40px 34px" }}>
        {data.summary.trim() ? (
          <section style={{ marginBottom: "20px" }}>
            <ElegantTitle label="Profil" accentHex={accent.hex} rule={softRule} />
            <p style={{ fontSize: "12.5px", lineHeight: 1.6, color: INK_SOFT, margin: 0 }}>
              {data.summary}
            </p>
          </section>
        ) : null}

        {data.experiences.length > 0 ? (
          <section style={{ marginBottom: "20px" }}>
            <ElegantTitle label="Expériences professionnelles" accentHex={accent.hex} rule={softRule} />
            <div style={{ position: "relative", paddingLeft: "18px" }}>
              {/* Ligne verticale de la frise */}
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  left: "3px",
                  top: "6px",
                  bottom: "6px",
                  width: "2px",
                  background: softRule,
                }}
              />
              {data.experiences.map((experience, index) => (
                <div
                  key={experience.id}
                  style={{
                    position: "relative",
                    marginBottom: index === data.experiences.length - 1 ? 0 : "14px",
                  }}
                >
                  <div
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      left: "-18px",
                      top: "4px",
                      width: "8px",
                      height: "8px",
                      borderRadius: "50%",
                      background: accent.hex,
                    }}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      gap: "10px",
                    }}
                  >
                    <div style={{ fontSize: "13px", fontWeight: 700, color: INK }}>
                      {experience.position}
                    </div>
                    <div style={{ fontSize: "11px", color: INK_MUTED, whiteSpace: "nowrap" }}>
                      {formatPeriod(experience.startDate, experience.endDate, experience.current)}
                    </div>
                  </div>
                  <div style={{ fontSize: "12px", color: INK_SOFT, marginTop: "2px" }}>
                    <strong style={{ color: accent.hex, fontWeight: 600 }}>
                      {experience.company}
                    </strong>
                    {experience.city ? (
                      <span style={{ color: INK_MUTED }}> · {experience.city}</span>
                    ) : null}
                  </div>
                  <Bullets text={experience.description} />
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {data.education.length > 0 ? (
          <section style={{ marginBottom: "20px" }}>
            <ElegantTitle label="Formation" accentHex={accent.hex} rule={softRule} />
            {data.education.map((item, index) => (
              <div
                key={item.id}
                style={{ marginBottom: index === data.education.length - 1 ? 0 : "12px" }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    gap: "10px",
                  }}
                >
                  <div style={{ fontSize: "12.5px", fontWeight: 700, color: INK }}>{item.degree}</div>
                  <div style={{ fontSize: "11px", color: INK_MUTED, whiteSpace: "nowrap" }}>
                    {formatPeriod(item.startDate, item.endDate, false)}
                  </div>
                </div>
                <div style={{ fontSize: "12px", color: INK_SOFT, marginTop: "2px" }}>
                  {item.school}
                  {item.city ? (
                    <span style={{ color: INK_MUTED }}> · {item.city}</span>
                  ) : null}
                </div>
                <Bullets text={item.description} />
              </div>
            ))}
          </section>
        ) : null}

        {data.skills.length > 0 ? (
          <section style={{ marginBottom: "20px" }}>
            <ElegantTitle label="Compétences" accentHex={accent.hex} rule={softRule} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {data.skills.map((skill) => (
                <span
                  key={skill.id}
                  style={{
                    fontSize: "11px",
                    color: accent.hex,
                    border: `1px solid ${withAlpha(accent.hex, 0.45)}`,
                    borderRadius: "999px",
                    padding: "3px 10px",
                  }}
                >
                  {skill.name}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        {data.languages.length > 0 || data.certifications.length > 0 || data.interests.length > 0 ? (
          <section style={{ marginBottom: "20px" }}>
            {data.languages.length > 0 ? (
              <>
                <ElegantTitle label="Langues" accentHex={accent.hex} rule={softRule} />
                <div style={{ fontSize: "12px", color: INK_SOFT, lineHeight: 1.6 }}>
                  {data.languages
                    .map((language) =>
                      language.level ? `${language.name} — ${language.level}` : language.name,
                    )
                    .join(" · ")}
                </div>
              </>
            ) : null}

            {data.certifications.length > 0 ? (
              <div style={{ marginTop: "18px" }}>
                <ElegantTitle label="Certifications" accentHex={accent.hex} rule={softRule} />
                <div style={{ fontSize: "12px", color: INK_SOFT, lineHeight: 1.6 }}>
                  {data.certifications
                    .map((certification) =>
                      [certification.name, certification.issuer, certification.year]
                        .filter((part) => part.trim())
                        .join(" — "),
                    )
                    .join(" · ")}
                </div>
              </div>
            ) : null}

            {data.interests.length > 0 ? (
              <div style={{ marginTop: "18px" }}>
                <ElegantTitle label="Centres d&apos;intérêt" accentHex={accent.hex} rule={softRule} />
                <div style={{ fontSize: "12px", color: INK_SOFT }}>
                  {data.interests.map((interest) => interest.name).join(" · ")}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}

function ElegantTitle({
  label,
  accentHex,
  rule,
}: {
  label: string;
  accentHex: string;
  rule: string;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "10px" }}>
      <span
        style={{
          fontSize: "13px",
          fontWeight: 700,
          textTransform: "uppercase",
          letterSpacing: "0.08em",
          color: accentHex,
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </span>
      <span style={{ flex: 1, height: "1px", background: rule }} aria-hidden="true" />
    </div>
  );
}
