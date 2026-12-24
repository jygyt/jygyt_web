import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate } from '@tanstack/react-router';
import { Compass, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { adminApi } from '@/lib/api';

const loginSchema = z.object({
  username: z.string().trim().min(1, '请输入管理员用户名'),
  password: z.string().min(1, '请输入登录密码'),
});

type LoginForm = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: 'admin', password: '' },
  });

  const onSubmit = async (values: LoginForm) => {
    try {
      await adminApi.login(values.username, values.password);
      toast.success('登录成功，欢迎回来');
      let rawRedirect = new URLSearchParams(window.location.search).get('redirect')?.trim() ?? '';
      if (rawRedirect.startsWith('"') && rawRedirect.endsWith('"') && rawRedirect.length >= 2) {
        try {
          const parsed = JSON.parse(rawRedirect);
          if (typeof parsed === 'string') rawRedirect = parsed.trim();
        } catch {
          rawRedirect = '';
        }
      }
      if (
        rawRedirect.startsWith('/') &&
        !rawRedirect.startsWith('//') &&
        !rawRedirect.includes('\\')
      ) {
        const normalized = rawRedirect.replace(/^\/admin(?=\/|\?|$)/, '') || '/';
        if (!normalized.startsWith('/login')) {
          window.location.assign(
            rawRedirect.startsWith('/admin') ? rawRedirect : `/admin${normalized}`,
          );
          return;
        }
      }
      void navigate({ to: '/' });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '登录失败');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Compass className="size-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">站长管理登录</h1>
            <p className="text-xs text-muted-foreground">使用 sa-token 安全会话保护</p>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="username" className="text-xs font-medium text-muted-foreground">
              用户名
            </label>
            <Input
              id="username"
              autoComplete="username"
              placeholder="admin"
              {...register('username')}
            />
            {errors.username && (
              <p className="text-xs text-destructive">{errors.username.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="text-xs font-medium text-muted-foreground">
              密码
            </label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="请输入管理员密码"
              {...register('password')}
            />
            {errors.password && (
              <p className="text-xs text-destructive">{errors.password.message}</p>
            )}
          </div>

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="size-4 animate-spin" />}
            {isSubmitting ? '验证中...' : '登录控制台'}
          </Button>
        </form>

        <div className="mt-5 border-t border-border pt-4 text-center">
          <a href="/" className="text-xs text-muted-foreground transition-colors hover:text-foreground">
            返回前台作品展示页
          </a>
        </div>
      </div>
    </div>
  );
}
