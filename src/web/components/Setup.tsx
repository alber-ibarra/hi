import { useState } from "preact/hooks";

const HELP: Record<string, string> = {
  ADMIN_PASSWORD: "La contraseña para entrar en este panel. Al menos 12 caracteres.",
  APP_SECRET: "Un texto largo inventado, de 32 caracteres o más. Protege los permisos guardados; no hace falta recordarlo.",
  IG_APP_ID: "El «Instagram app ID» de tu app de Meta.",
  IG_APP_SECRET: "El «Instagram app secret» de tu app de Meta.",
};

export function Setup(props: { missing: string[]; redirectUri?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <section class="gate-card setup">
      <h1>Falta configurar el panel</h1>
      <p>
        En Cloudflare, abre este Worker, entra en Settings, Variables and Secrets, y añade como «Secret»:
      </p>
      <dl>
        {props.missing.map((name) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{HELP[name]}</dd>
          </div>
        ))}
      </dl>
      {props.redirectUri && (
        <>
          <p>En tu app de Meta, registra esta dirección como «OAuth redirect URI»:</p>
          <p class="copy">
            <code>{props.redirectUri}</code>
            <button
              class="button"
              onClick={() => navigator.clipboard.writeText(props.redirectUri!).then(() => setCopied(true))}
            >
              {copied ? "Copiada" : "Copiar"}
            </button>
          </p>
        </>
      )}
      <p>Cuando termines, recarga esta página. El archivo README del proyecto explica cada paso.</p>
    </section>
  );
}
