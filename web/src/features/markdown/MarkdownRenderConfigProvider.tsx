import React, {
  type PropsWithChildren,
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";
import { api } from "@/src/utils/api";
import { MARKDOWN_RENDER_CHARACTER_LIMIT } from "@/src/utils/constants";

interface MarkdownRenderConfigContextType {
  characterLimit: number;
}

const MarkdownRenderConfigContext =
  createContext<MarkdownRenderConfigContextType | undefined>(undefined);

export const useMarkdownRenderCharacterLimit = (): number => {
  const context = useContext(MarkdownRenderConfigContext);
  if (!context) {
    return MARKDOWN_RENDER_CHARACTER_LIMIT;
  }
  return context.characterLimit;
};

export const MarkdownRenderConfigProvider = (props: PropsWithChildren) => {
  const [characterLimit, setCharacterLimit] = useState<number>(
    MARKDOWN_RENDER_CHARACTER_LIMIT,
  );

  const { data } = api.public.markdownRenderConfig.useQuery(undefined, {
    staleTime: Infinity,
  });

  useEffect(() => {
    if (data?.characterLimit !== undefined) {
      setCharacterLimit(data.characterLimit);
    }
  }, [data?.characterLimit]);

  return (
    <MarkdownRenderConfigContext.Provider value={{ characterLimit }}>
      {props.children}
    </MarkdownRenderConfigContext.Provider>
  );
};
