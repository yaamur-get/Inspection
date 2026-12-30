/**
 * يغلّف أي قائمة اختيار (Select) ويضيف داخلها خيار «✏️ اكتب بطريقتك».
 * لو اختاره الفني تتحول الخانة لكتابة حرة مع زر التصحيح الإملائي.
 */
import React, { useState } from "react";
import { SelectItem, SelectContent } from "@/components/ui/select";
import { SpellInput } from "@/components/SpellInput";

export const WRITE_VALUE = "__write__";
/** البند الاحتياطي اللي ينحفظ معه «اسم البند المكتوب» (موجود تحت كل بند رئيسي) */
export const CUSTOM_SUB_ITEM_NAME = "Other (custom)";
export const isRegularSubItem = (s: { name?: string | null }) => s.name !== CUSTOM_SUB_ITEM_NAME;

interface Props {
  /** النص المكتوب (فاضي = وضع القائمة) */
  value: string;
  onChange: (value: string) => void;
  /** القائمة تنفتح بس إذا هذا true (مثلاً لازم يختار البند الرئيسي أول) */
  enabled: boolean;
  placeholder?: string;
  onEnterWrite?: () => void;
  onExitWrite?: () => void;
  /** خانات إضافية في وضع الكتابة (مثل الوحدة) */
  extra?: React.ReactNode;
  children: React.ReactElement;
}

type ElementWithChildren = React.ReactElement<{ children?: React.ReactNode }>;

export function WriteOrSelect({ value, onChange, enabled, placeholder, onEnterWrite, onExitWrite, extra, children }: Props) {
  const [writing, setWriting] = useState(!!value);

  if (writing) {
    return (
      <div className="space-y-2 rounded-xl border-2 border-dashed border-yaamur-secondary-dark p-2">
        <SpellInput value={value} onChange={onChange} placeholder={placeholder || "اكتب هنا"} />
        {extra}
        <button
          type="button"
          onClick={() => {
            onChange("");
            setWriting(false);
            onExitWrite?.();
          }}
          className="text-xs text-yaamur-primary underline"
        >
          ↩ رجوع للاختيار من القائمة
        </button>
      </div>
    );
  }

  const select = children as React.ReactElement<{
    onValueChange?: (v: string) => void;
    disabled?: boolean;
    children?: React.ReactNode;
  }>;
  const originalOnChange = select.props.onValueChange;
  const injected = React.Children.map(select.props.children, (child) => {
    if (React.isValidElement(child) && child.type === SelectContent) {
      const content = child as ElementWithChildren;
      return React.cloneElement(content, {
        children: (
          <>
            <SelectItem value={WRITE_VALUE}>✏️ اكتب بطريقتك</SelectItem>
            {content.props.children}
          </>
        ),
      });
    }
    return child;
  });

  return React.cloneElement(select, {
    disabled: !enabled,
    onValueChange: (v: string) => {
      if (v === WRITE_VALUE) {
        setWriting(true);
        onEnterWrite?.();
        return;
      }
      originalOnChange?.(v);
    },
    children: injected,
  });
}

export default WriteOrSelect;
