import { Field } from "../ui";

/** Names speech-to-text should expect. Read the text with parseNames. */
export function NamesField({ value, onChangeText }: { value: string; onChangeText: (text: string) => void }) {
  return (
    <Field
      label="Names you say in answers"
      value={value}
      onChangeText={onChangeText}
      placeholder="College, companies, projects"
      hint="Put a comma between names. Your own name is already included."
      autoCorrect={false}
      multiline
      maxLength={1500}
    />
  );
}
